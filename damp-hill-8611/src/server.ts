import { routeAgentRequest, type Schedule } from "agents";
import { getSchedulePrompt } from "agents/schedule";

import { AIChatAgent } from "@cloudflare/ai-chat";
import {
  generateId,
  streamText,
  generateText,
  type StreamTextOnFinishCallback,
  stepCountIs,
  createUIMessageStream,
  convertToModelMessages,
  createUIMessageStreamResponse,
  type ToolSet
} from "ai";

import { createWorkersAI } from "workers-ai-provider";
import { processToolCalls, cleanupMessages } from "./utils";
import { tools, executions } from "./tools";

type AgentMemory = {
  // A lightweight running summary for "memory"
  summary?: string;
  // Count of user turns so we can periodically refresh summary
  turns?: number;
};

// Workers AI model id (Llama 3.3 70B fp8-fast)
const WORKERS_AI_MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";

/**
 * Chat Agent implementation (Durable Object-backed via Agents)
 * - Uses Workers AI (Llama 3.3)
 * - Stores a rolling summary in agent state as "memory"
 */
export class Chat extends AIChatAgent<Env> {
  private getMemory(): AgentMemory {
    // AIChatAgent has `this.state`, not `this.getState()`
    return (this.state as AgentMemory) ?? {};
  }
  
  private async setMemory(next: AgentMemory): Promise<void> {
    await this.setState(next);
  }

  /**
   * Periodically update the rolling summary ("memory") every N user turns.
   * This keeps memory small and demonstrates state usage.
   */
  private async maybeUpdateSummary(workersai: ReturnType<typeof createWorkersAI>) {
    const mem = await this.getMemory();
    const turns = mem.turns ?? 0;

    // Update summary every 4 user turns (tweak as you like)
    if (turns % 4 !== 0) return;

    // Summarize only the latest portion to keep token usage reasonable
    const lastMessages = this.messages.slice(-12);

    const summaryResult = await generateText({
      model: workersai(WORKERS_AI_MODEL),
      messages: [
        {
          role: "system",
          content:
            "Summarize the conversation so far into 3-6 bullet points. " +
            "Capture user goals, constraints, and any decisions. Be concise."
        },
        {
          role: "user",
          content: JSON.stringify(lastMessages)
        }
      ]
    });

    await this.setMemory({
      ...mem,
      summary: summaryResult.text
    });
  }

  async onChatMessage(
    onFinish: StreamTextOnFinishCallback<ToolSet>,
    _options?: { abortSignal?: AbortSignal }
  ) {
    // ✅ IMPORTANT:
    // In this template, Workers AI is available via env.AI binding.
    // AIChatAgent doesn't pass env into onChatMessage directly,
    // so we access it using the built-in DO environment via `this.env`.
    // If your template doesn't provide `this.env`, see note below.
    const workersai = createWorkersAI({ binding: (this as any).env.AI });

    // increment turns for memory refresh
    const mem = await this.getMemory();
    const nextTurns = (mem.turns ?? 0) + 1;
    await this.setMemory({ ...mem, turns: nextTurns });

    // update rolling summary occasionally
    await this.maybeUpdateSummary(workersai);

    // tools (including MCP tools if enabled in your template)
    const allTools = {
      ...tools,
      ...this.mcp.getAITools()
    };

    const memAfter = await this.getMemory();
    const memoryBlock = memAfter.summary
      ? `\n\nMemory (rolling summary):\n${memAfter.summary}\n`
      : "";

    const stream = createUIMessageStream({
      execute: async ({ writer }) => {
        const cleanedMessages = cleanupMessages(this.messages);

        const processedMessages = await processToolCalls({
          messages: cleanedMessages,
          dataStream: writer,
          tools: allTools,
          executions
        });

        const result = streamText({
          system: `You are a helpful assistant.

${getSchedulePrompt({ date: new Date() })}

${memoryBlock}

If the user asks to schedule a task, use the schedule tool to schedule the task.
`,
          messages: await convertToModelMessages(processedMessages),

          // ✅ Workers AI model instance
          model: workersai(WORKERS_AI_MODEL),

          tools: allTools,
          onFinish: onFinish as unknown as StreamTextOnFinishCallback<typeof allTools>,
          stopWhen: stepCountIs(10)
        });

        writer.merge(result.toUIMessageStream());
      }
    });

    return createUIMessageStreamResponse({ stream });
  }

  async executeTask(description: string, _task: Schedule<string>) {
    await this.saveMessages([
      ...this.messages,
      {
        id: generateId(),
        role: "user",
        parts: [{ type: "text", text: `Running scheduled task: ${description}` }],
        metadata: { createdAt: new Date() }
      }
    ]);
  }
}

/**
 * Worker entry point: route requests to the agent runtime
 */
export default {
  async fetch(request: Request, env: Env, _ctx: ExecutionContext) {
    const url = new URL(request.url);

    // ✅ required by the UI component
    if (url.pathname === "/check-open-ai-key") {
      return Response.json({ success: !!env.OPENAI_API_KEY });
    }

    // ✅ required by the UI (some templates fetch this)
    if (url.pathname === "/meta.json") {
      return Response.json({ ok: true });
      // If you want, you can include useful info:
      // return Response.json({ ok: true, hasAI: !!env.AI, hasOpenAI: !!env.OPENAI_API_KEY });
    }

    return (
      (await routeAgentRequest(request, env)) ||
      new Response("Not found", { status: 404 })
    );
  }
} satisfies ExportedHandler<Env>;
