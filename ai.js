const GEMINI_KEY = process.env.GEMINI_API_KEY || '';
const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash-lite:generateContent';

const FALLBACK_COMMENTARY = [
  'Good length ball, pushed to mid-on.',
  'Short and wide, cut away for runs.',
  'Full toss, driven straight down the ground.',
  'Tight line, defended back to the bowler.',
  'Yorker, dug out to the off side.',
  'Slower ball, mistimed to mid-wicket.',
  'Edged and taken! Big wicket.',
  'Slog swept into the crowd for six!',
  'Dot ball, pressure building.',
  'Quick single, good running.',
];

async function callGemini(prompt, maxTokens = 80) {
  if (!GEMINI_KEY) return null;
  try {
    const res = await fetch(`${GEMINI_URL}?key=${GEMINI_KEY}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(4000),
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { maxOutputTokens: maxTokens, temperature: 0.7 }
      })
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || null;
  } catch {
    return null;
  }
}

export async function generateCommentary(ball) {
  const prompt = `You are a cricket commentator. One short sentence (max 12 words) for this ball: innings ${ball.innings}, over ${ball.over}.${ball.ball}, ${ball.runs} runs${ball.wicket ? ', WICKET' : ''}. No emojis.`;
  const text = await callGemini(prompt, 40);
  if (text) return text;
  return FALLBACK_COMMENTARY[Math.floor(Math.random() * FALLBACK_COMMENTARY.length)];
}

export async function answerQuestion(question, facts) {
  const prompt = `You are a cricket match assistant. Answer ONLY using these facts. If facts don't contain the answer, say "I don't have that information yet."\n\nFACTS:\n${JSON.stringify(facts, null, 2)}\n\nQUESTION: ${question}\n\nAnswer in one or two short sentences.`;
  const text = await callGemini(prompt, 120);
  if (text) return text;
  return `Based on the data: ${facts.score}/${facts.wickets} after ${facts.over}.${facts.ball} overs in innings ${facts.innings}.`;
}

const BLOCKED_PATTERNS = [
  /\b(abuse|slur|hate|idiot|stupid)\b/i,
];

export async function moderateMessage(text) {
  for (const re of BLOCKED_PATTERNS) {
    if (re.test(text)) return { allowed: false, reason: 'blocked word' };
  }
  const prompt = `Is this chat message abusive, hateful, or spam? Reply only YES or NO.\n\nMessage: "${text}"`;
  const result = await callGemini(prompt, 5);
  if (result && result.toUpperCase().startsWith('YES')) {
    return { allowed: false, reason: 'moderation' };
  }
  return { allowed: true };
}