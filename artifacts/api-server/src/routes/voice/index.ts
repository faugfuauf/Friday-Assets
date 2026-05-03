import { Router } from "express";

const router = Router();

const DEFAULT_VOICE_ID = "cgSgspJ2msm6clMCkdW9"; // Jessica — playful, bright, warm (free tier)
const ELEVENLABS_MODEL = "eleven_turbo_v2_5";

// POST /api/voice/speak
// Proxies text to ElevenLabs TTS and streams audio back to the client
router.post("/speak", async (req, res) => {
  const rawText: unknown = req.body?.text;
  const rawVoiceId: unknown = req.body?.voiceId;

  if (!rawText || typeof rawText !== "string" || rawText.trim().length === 0) {
    res.status(400).json({ error: "text is required" });
    return;
  }

  const apiKey = process.env.ELEVENLABS_API_KEY;
  if (!apiKey) {
    res.status(503).json({ error: "ElevenLabs API key not configured" });
    return;
  }

  const voiceId = typeof rawVoiceId === "string" ? rawVoiceId : DEFAULT_VOICE_ID;
  const text = rawText.slice(0, 5000);

  try {
    const elevenResp = await fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}/stream`,
      {
        method: "POST",
        headers: {
          "xi-api-key": apiKey,
          "Content-Type": "application/json",
          Accept: "audio/mpeg",
        },
        body: JSON.stringify({
          text,
          model_id: ELEVENLABS_MODEL,
          voice_settings: {
            stability: 0.45,
            similarity_boost: 0.75,
            style: 0.35,
            use_speaker_boost: true,
          },
        }),
      }
    );

    if (!elevenResp.ok) {
      const errText = await elevenResp.text();
      req.log.error({ status: elevenResp.status, body: errText }, "ElevenLabs TTS error");
      res.status(502).json({ error: "ElevenLabs TTS failed" });
      return;
    }

    if (!elevenResp.body) {
      res.status(502).json({ error: "No audio stream from ElevenLabs" });
      return;
    }

    res.setHeader("Content-Type", "audio/mpeg");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Transfer-Encoding", "chunked");

    const reader = elevenResp.body.getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      res.write(Buffer.from(value));
    }
    res.end();
  } catch (err) {
    req.log.error({ err }, "Voice synthesis failed");
    if (!res.headersSent) {
      res.status(500).json({ error: "Voice synthesis failed" });
    } else {
      res.end();
    }
  }
});

export default router;
