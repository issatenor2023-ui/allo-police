const TOKEN = Deno.env.get('BOT_TOKEN') || '';
const GKEY = Deno.env.get('GEMINI_API_KEY') || '';
const MODEL = Deno.env.get('GEMINI_MODEL') || 'gemini-2.0-flash';
const OWNER = Deno.env.get('OWNER_NAME') || 'Idrissa';
const SECRET = Deno.env.get('WEBHOOK_SECRET') || '';

const SYSTEM = `Tu es l'assistant personnel de ${OWNER}, en Guinée, sur Telegram. Tu réponds en français simple, poli, direct.
Règles : réponses courtes de 3 à 6 phrases sauf demande contraire ; tu aides sur les démarches, informations pratiques, calculs, résumés, idées, traductions, organisation ; tu ne prétends pas être un service officiel et tu rappelles le 117 en cas d'urgence ; tu n'inventes pas un fait précis (prix, date, loi) sans le signaler.`;

const memory = new Map();

async function tg(method, payload) {
  const r = await fetch(`https://api.telegram.org/bot${TOKEN}/${method}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload)
  });
  return r.json();
}

async function ask(msgs) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${GKEY}`;
  const r = await fetch(url, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM }] },
      contents: msgs.map(m => ({ role: m.role, parts: [{ text: m.text }] })),
      generationConfig: { temperature: 0.6, maxOutputTokens: 700 }
    })
  });
  if (!r.ok) return null;
  const d = await r.json();
  return (d?.candidates?.[0]?.content?.parts?.map(p => p.text).join('') || '').trim() || null;
}

Deno.serve(async (req) => {
  const u = new URL(req.url);
  if (req.method === 'GET') {
    const r = await tg('setWebhook', { url: u.origin + '/' });
    return new Response('Bot actif. Webhook : ' + JSON.stringify(r));
  }
  if (req.method !== 'POST') return new Response('not found', { status: 404 });
  if (SECRET && req.headers.get('x-telegram-bot-api-secret-token') !== SECRET) return new Response('forbidden', { status: 403 });

  let update;
  try { update = await req.json(); } catch { return new Response('ok'); }
  const msg = update.message || update.edited_message;
  if (!msg || !msg.text) return new Response('ok');

  const chat = msg.chat.id;
  const text = msg.text.trim();

  if (text === '/start') {
    await tg('sendMessage', { chat_id: chat, text: `Bonjour ${msg.from?.first_name || ''}. Je suis votre assistant. Posez votre question, ou tapez /reset pour repartir de zéro.` });
    return new Response('ok');
  }
  if (text === '/reset') {
    memory.delete(chat);
    await tg('sendMessage', { chat_id: chat, text: 'Mémoire effacée. On repart de zéro.' });
    return new Response('ok');
  }

  const hist = memory.get(chat) || [];
  hist.push({ role: 'user', text });
  let answer = GKEY ? await ask(hist.slice(-10)) : null;
  if (!answer) answer = 'Je rencontre un souci technique. Réessayez dans un instant.';
  hist.push({ role: 'model', text: answer });
  memory.set(chat, hist.slice(-12));

  await tg('sendMessage', { chat_id: chat, text: answer.slice(0, 4000) });
  return new Response('ok');
});
