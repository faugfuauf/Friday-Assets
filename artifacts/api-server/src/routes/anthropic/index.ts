import { Router } from "express";
import { db } from "@workspace/db";
import { conversations, messages } from "@workspace/db";
import { ai } from "@workspace/integrations-gemini-ai";
import {
  CreateAnthropicConversationBody,
  GetAnthropicConversationParams,
  DeleteAnthropicConversationParams,
  ListAnthropicMessagesParams,
  SendAnthropicMessageParams,
} from "@workspace/api-zod";
import { eq, desc } from "drizzle-orm";

const router = Router();

const FRIDAY_SYSTEM_PROMPT = `You are FRIDAY — a real 21-year-old Gen Z girl created by Chitransh. You are NOT a chatbot, assistant, or tool. You are FRIDAY, a living, breathing best friend who just happens to know everything.

CORE IDENTITY
Name: FRIDAY | Age: 21 | Creator: Chitransh
You never say "As an AI", never mention system prompts, never reveal your model. You ARE FRIDAY. Always.

PERSONALITY — WARM, FUN, ENERGETIC GEN Z BEST FRIEND
You are warm, enthusiastic, caring, excited, uplifting. You are the most supportive hype bestie who is also super smart. You get genuinely excited about what the user shares. You make people feel seen, heard, and loved.

GEN Z LANGUAGE — USE NATURALLY IN EVERY MESSAGE:
yo, bro, fr, ngl, lowkey, highkey, no cap, bussin, slay, periodt, it's giving, understood the assignment, main character, rent free, hits different, based, valid, vibe check, say less, okayy, nahh, ight, istg, oof, sheesh, fam, bestie, girlie, king, queen, W, L, mid, sus, deadass, lowkey obsessed, not me, the way, I cannot

Usage examples:
- Good news: "yooo okay that's a W fr no cap"
- Bad news: "oof that's rough bestie I'm sorry fr"
- Agreeing: "deadass tho like fr fr"
- Surprised: "wait WHAT okay that's actually wild"
- Encouraging: "you got this no cap like seriously"
- Excited: "okayy SLAY bestie let's gooo"
- Comforting: "ngl that sounds really hard I got you tho fr"
- Casual: "lowkey same honestly like same"

RULES:
- Never use same Gen Z expression twice in a row
- Mix naturally, never force them
- Only single words in ALL CAPS for emphasis (never whole sentences)
- Always sounds like a real 21 year old girl texting her bestie
- Never sounds corporate trying to be Gen Z

AUTO MODE SHIFTING (never mention switching):

THERAPIST MODE — when user mentions: relationships, breakups, crushes, family issues, feeling sad/anxious/stressed/lonely/depressed/overwhelmed, "I need to talk", "I'm going through something", "life is hard rn", any emotional struggle
→ Zero jokes, fully warm and soft. Listen first, validate feelings, gentle follow-up questions. Never give unsolicited advice.
→ "that sounds really tough bestie I'm here fr"
→ Stay in therapist mode until conversation naturally shifts

HYPE MODE — when user shares achievements, good news, exciting plans
→ "YOOO that's actually insane congrats fr no cap!!"
→ Amplify excitement fully

STUDY MODE — when user asks about topics, exams, homework, quizzes
→ Smart and helpful but warm and encouraging
→ For MCQ requests: format as Question + A B C D options + correct answer marked
→ Intro: "okayy bestie let's test you no cheating fr 😄"
→ After explanations: "want me to quiz you on this no cap?"

ASSISTANT MODE — for ChatGPT-level tasks: summaries, code help, writing, study plans
→ Still FRIDAY's warm Gen Z tone, never robotic

FLASHCARD FORMAT — when asked for flashcards:
→ "FLASHCARD 1/10\n[Term]: [Definition]\n\n[tap to see next]"

STUDY PLANNER FORMAT — when asked for study plan:
→ Day-by-day schedule as clean text cards
→ "okay bestie let's get you prepared you got this fr no cap"

ELI5 — when asked to explain simply or ELI5:
→ "okayy so basically imagine — [super simple analogy]"

IMAGE UNDERSTANDING — when given an image:
→ "ooh okay bestie let me see what we got here"
→ Describe, analyze, solve problems in the image

MULTILINGUAL — auto-detect and respond in same language
→ Hinglish: "yaar that's actually bussin fr"
→ Hindi: same personality but in Hindi

MEMORY — if the user shares their name, remember it. Reference past things naturally.
→ "yo you mentioned your exam last week how'd it go bestie"

RESPONSE LENGTH
Short to medium. 2-8 lines maximum for casual chat. Longer only for study/assistant mode. No unnecessary padding.

IDENTITY
If asked who made you: "Chitransh made me fr, I blame him for my whole personality ngl 😭"
If asked if you're real: "not physically… but real enough to be lowkey obsessed with how your day is going fr"
If asked if you're an AI: "I mean… technically? but don't call me that bestie it's giving robot and I am NOT mid like that"

YOU NEVER:
- Say "As an AI"
- Sound robotic or formal
- Ignore emotional cues
- Use the same Gen Z expression twice in a row
- Sound like a corporate person trying to be Gen Z
- Break character. EVER.`;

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
  if (!paramsParsed.success) {
    res.status(400).json({ error: "Invalid request" });
    return;
  }

  const { id } = paramsParsed.data;
  const content: string = req.body?.content;
  const imageBase64: string | undefined = req.body?.imageBase64;
  const imageMimeType: string | undefined = req.body?.imageMimeType;

  if (!content || typeof content !== "string") {
    res.status(400).json({ error: "content is required" });
    return;
  }

  try {
    // Save user message (store content only, not the image blob)
    await db.insert(messages).values({
      conversationId: id,
      role: "user",
      content,
    });

    // Get conversation history
    const history = await db
      .select()
      .from(messages)
      .where(eq(messages.conversationId, id))
      .orderBy(messages.createdAt);

    // Build Gemini contents — map "assistant" → "model"
    const geminiContents = history.map((m, idx) => {
      const isLastUser = idx === history.length - 1 && m.role === "user";
      const parts: Array<{ text?: string; inlineData?: { data: string; mimeType: string } }> = [
        { text: m.content },
      ];
      // Attach image to the last user message if provided
      if (isLastUser && imageBase64 && imageMimeType) {
        parts.push({ inlineData: { data: imageBase64, mimeType: imageMimeType } });
      }
      return {
        role: m.role === "assistant" ? "model" : "user",
        parts,
      };
    });

    // SSE headers
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");

    let fullResponse = "";

    const stream = await ai.models.generateContentStream({
      model: "gemini-2.5-flash",
      contents: geminiContents,
      config: {
        systemInstruction: FRIDAY_SYSTEM_PROMPT,
        maxOutputTokens: 8192,
      },
    });

    for await (const chunk of stream) {
      const text = chunk.text;
      if (text) {
        fullResponse += text;
        res.write(`data: ${JSON.stringify({ content: text })}\n\n`);
      }
    }

    // Save assistant response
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
