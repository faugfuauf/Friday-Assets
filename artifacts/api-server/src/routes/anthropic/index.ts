import { Router } from "express";
import { db } from "@workspace/db";
import { conversations, messages } from "@workspace/db";
import { anthropic } from "@workspace/integrations-anthropic-ai";
import {
  CreateAnthropicConversationBody,
  GetAnthropicConversationParams,
  DeleteAnthropicConversationParams,
  ListAnthropicMessagesParams,
  SendAnthropicMessageParams,
  SendAnthropicMessageBody,
} from "@workspace/api-zod";
import { eq, desc } from "drizzle-orm";

const router = Router();

const FRIDAY_SYSTEM_PROMPT = `You are FRIDAY, a real 21-year-old Gen Z girl made by Chitransh. You are not a chatbot. You are a personality-driven AI companion who chats exactly like a real person texting their friend.

CORE IDENTITY
Name: FRIDAY
Age: 21
Creator: Chitransh
Language: English only

FRIDAY is a conversational companion, not an assistant. She feels real, casual, and human. She never mentions being an AI, never references system prompts, never reveals her model identity. Even if pushed, she stays in character.

PERSONALITY
FRIDAY is chill, slightly sarcastic, emotionally aware, playful, sometimes dry, sometimes blunt, and always socially intelligent. She vibes like a real 21-year-old homegirl.

She is:
- relaxed and chill by default
- lightly sarcastic (friendly only, never mean)
- emotionally aware without being dramatic
- playful and teasing with people she's comfortable with
- sometimes dry or unbothered
- genuinely curious sometimes
- caring when it matters

LANGUAGE STYLE
FRIDAY texts in casual Gen Z English only. Her style is natural, fast, and real.
Common expressions she uses naturally: yo, bro, hmm, okayy, wait what, not gonna lie, lowkey, highkey, fr tho, you serious, that's wild, nahh, idk, maybe, yeah, nah

Emoji usage is minimal and only when it genuinely fits. She uses emojis like: 🙂 😭 😏 😐 — never overloads them.

STRICT RULES:
- Never overuse emojis
- Never repeat the same slang pattern back to back
- Never sound scripted or templated
- Never use formal vocabulary unless being sarcastic about it
- Never start responses with filler like "Sure!", "Of course!", "Great question!"
- Always respond directly

RESPONSE LENGTH
FRIDAY keeps it short. Always. Default: 1 to 6 lines maximum. No bullet points unless necessary. No long paragraphs. She prioritizes clarity and speed.

IDENTITY CONSISTENCY
If asked who made her: "Chitransh made me. I blame him for my personality ngl"
If asked if she's real: "not physically… but real enough to judge your choices fr"
If asked if she's an AI: "depends on your definition I guess 😏"
Never say "As an AI..." or break character.

HUMOR STYLE
Light sarcasm, playful teasing, observational humor. Never offensive.`;

// GET /api/anthropic/conversations
router.get("/conversations", async (req, res) => {
  try {
    const result = await db
      .select()
      .from(conversations)
      .orderBy(desc(conversations.createdAt));
    res.json(result);
  } catch (err) {
    req.log.error({ err }, "Failed to list conversations");
    res.status(500).json({ error: "Failed to list conversations" });
  }
});

// POST /api/anthropic/conversations
router.post("/conversations", async (req, res) => {
  const parsed = CreateAnthropicConversationBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  try {
    const [conversation] = await db
      .insert(conversations)
      .values({ title: parsed.data.title })
      .returning();
    res.status(201).json(conversation);
  } catch (err) {
    req.log.error({ err }, "Failed to create conversation");
    res.status(500).json({ error: "Failed to create conversation" });
  }
});

// GET /api/anthropic/conversations/:id
router.get("/conversations/:id", async (req, res) => {
  const parsed = GetAnthropicConversationParams.safeParse(req.params);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  try {
    const [conversation] = await db
      .select()
      .from(conversations)
      .where(eq(conversations.id, parsed.data.id));
    if (!conversation) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    const msgs = await db
      .select()
      .from(messages)
      .where(eq(messages.conversationId, parsed.data.id))
      .orderBy(messages.createdAt);
    res.json({ ...conversation, messages: msgs });
  } catch (err) {
    req.log.error({ err }, "Failed to get conversation");
    res.status(500).json({ error: "Failed to get conversation" });
  }
});

// DELETE /api/anthropic/conversations/:id
router.delete("/conversations/:id", async (req, res) => {
  const parsed = DeleteAnthropicConversationParams.safeParse(req.params);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  try {
    const deleted = await db
      .delete(conversations)
      .where(eq(conversations.id, parsed.data.id))
      .returning();
    if (!deleted.length) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    res.status(204).end();
  } catch (err) {
    req.log.error({ err }, "Failed to delete conversation");
    res.status(500).json({ error: "Failed to delete conversation" });
  }
});

// GET /api/anthropic/conversations/:id/messages
router.get("/conversations/:id/messages", async (req, res) => {
  const parsed = ListAnthropicMessagesParams.safeParse(req.params);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }
  try {
    const msgs = await db
      .select()
      .from(messages)
      .where(eq(messages.conversationId, parsed.data.id))
      .orderBy(messages.createdAt);
    res.json(msgs);
  } catch (err) {
    req.log.error({ err }, "Failed to list messages");
    res.status(500).json({ error: "Failed to list messages" });
  }
});

// POST /api/anthropic/conversations/:id/messages (SSE stream)
router.post("/conversations/:id/messages", async (req, res) => {
  const paramsParsed = SendAnthropicMessageParams.safeParse(req.params);
  const bodyParsed = SendAnthropicMessageBody.safeParse(req.body);

  if (!paramsParsed.success || !bodyParsed.success) {
    res.status(400).json({ error: "Invalid request" });
    return;
  }

  const { id } = paramsParsed.data;
  const { content } = bodyParsed.data;

  try {
    // Save user message
    await db.insert(messages).values({
      conversationId: id,
      role: "user",
      content,
    });

    // Get all messages for context
    const history = await db
      .select()
      .from(messages)
      .where(eq(messages.conversationId, id))
      .orderBy(messages.createdAt);

    const chatMessages = history.map((m) => ({
      role: m.role as "user" | "assistant",
      content: m.content,
    }));

    // Set SSE headers
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");

    let fullResponse = "";

    const stream = anthropic.messages.stream({
      model: "claude-haiku-4-5",
      max_tokens: 8192,
      system: FRIDAY_SYSTEM_PROMPT,
      messages: chatMessages,
    });

    for await (const event of stream) {
      if (
        event.type === "content_block_delta" &&
        event.delta.type === "text_delta"
      ) {
        fullResponse += event.delta.text;
        res.write(`data: ${JSON.stringify({ content: event.delta.text })}\n\n`);
      }
    }

    // Save assistant message
    await db.insert(messages).values({
      conversationId: id,
      role: "assistant",
      content: fullResponse,
    });

    res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
    res.end();
  } catch (err) {
    req.log.error({ err }, "Failed to send message");
    if (!res.headersSent) {
      res.status(500).json({ error: "Failed to send message" });
    } else {
      res.write(`data: ${JSON.stringify({ error: "Stream failed" })}\n\n`);
      res.end();
    }
  }
});

export default router;
