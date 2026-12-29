// A small question to the cheapest model, outside the conversation, for a skill that has to think by itself. The answer
// comes back in the shape that was asked for.
const MODEL = 'claude-haiku-5-5';

export const picture = (data) => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } });

// client() gives the Claude client, or null when there is none.
export const thinker = (client) => async ({ system, text, image, shape }) => {
  const claude = client();
  if (!claude) throw new Error('there is no Claude key');
  const reply = await claude.messages.stream({
    model: MODEL,
    max_tokens: 2_000,
    system,
    output_config: { format: { type: 'json_schema', schema: { type: 'object', additionalProperties: false, required: Object.keys(shape), properties: shape } } },
    messages: [{ role: 'user', content: [...(image ? [picture(image)] : []), { type: 'text', text }] }],
  }, { timeout: 60_000 }).finalMessage();
  return JSON.parse(reply.content.filter((b) => b.type === 'text').map((b) => b.text).join(''));
};
