# cf_ai_Cloudfare-AI-App-Assesment
Cloudflare AI Memory Chat

A Cloudflare-native AI chat application that demonstrates how to build stateful, scalable AI systems using Workers AI, Durable Objects, Workflows, and Pages.

Overview

This project is an AI-powered chat app built entirely on Cloudflare.
It uses Llama 3.3 on Workers AI and maintains conversation context efficiently by combining short-term chat history with an automatically generated long-term memory summary.

The goal is to show how production AI systems can remain fast, reliable, and cost-efficient as conversations grow.

Architecture

Pages (UI)
→ Worker API
→ Workers AI (LLM)
→ Durable Objects (state)
→ Workflows (summarization)

Core components

Workers AI: Llama 3.3 for chat and summarization

Durable Objects: Per-conversation state (messages + memory summary)

Workflows: Periodic summarization coordination

Pages: Lightweight chat interface for user input

Memory & Workflow Design

Short-term memory: Most recent chat messages included directly in the prompt

Long-term memory: Compact AI-generated summary capturing stable context

Every 10 messages, a Workflow:

Reads recent chat history from the Durable Object

Uses the LLM to generate an updated summary

Stores the summary back into durable state

This mirrors how real-world AI agents manage context at scale.

Why This Design

This project demonstrates patterns relevant to Cloudflare engineering:

Stateful services at the edge

Asynchronous coordination with Workflows

Scalable LLM usage without unbounded prompts

Clear separation of compute, state, and orchestration

It emphasizes reliability, performance, and maintainability over demo-only functionality.

Running Locally

Requirements

Node.js

Cloudflare Wrangler CLI

Workers AI enabled

npm install
npx wrangler dev

Deployment
npx wrangler deploy
npx wrangler pages deploy web


Update the UI to point to the deployed Worker API URL.

Summary

This repository shows how to build an AI-powered application on Cloudflare that:

Maintains durable memory

Coordinates multi-step AI workflows

Operates efficiently at the edge

Reflects real production architecture