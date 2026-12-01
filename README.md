# Decathlon AI Customer Support Assistant

## Project Overview

This project is a multi-store AI-powered customer support application inspired by Decathlon.

The application helps customers get answers to common store-related questions using AI and store-specific knowledge. Each store has its own manager, knowledge base and customer chat interface.

When the AI cannot find a reliable answer, the question is forwarded to the store manager for a response.

## Project Objectives

- Manage multiple stores with separate access.
- Allow store managers to add and manage knowledge.
- Support PDF, text and price-list uploads.
- Provide AI-powered customer support in English and Hindi.
- Use PostgreSQL with pgvector for semantic knowledge search.
- Forward unanswered questions to store managers.
- Send manager replies to customers through email.
- Improve AI answers using manager feedback and lessons.
- Provide a head-office dashboard to monitor store activity.

## Planned Technology Stack

| Technology          | Purpose           |
| ------------------- | ----------------- |
| React + TypeScript  | Frontend          |
| Node.js + Express   | Backend           |
| PostgreSQL          | Database          |
| pgvector            | Semantic search   |
| Prisma              | Database ORM      |
| Claude API / Gemini | AI integration    |
| Resend              | Email integration |

*Final technology and AI model selections will be confirmed during the architecture phase.*

## Project Modules

1. Store Management
2. Knowledge Management
3. Customer AI Chat
4. Pending Questions
5. Answer Feedback and AI Learning
6. Head Office Dashboard

## Project Status

**Status:** Planning and Architecture Phase

The database design, system architecture and implementation plan are currently being preparing.

## Author

**Bharath Goud**

GitHub: [https://github.com/Bharathgoudganagoni](https://github.com/Bharathgoudganagoni)
