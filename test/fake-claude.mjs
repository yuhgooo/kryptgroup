// A pretend Claude API, so tests cost nothing and need no key. Give it the replies in order: each is a string, a
// { tool, input } call, a list of those, or { status } for an error. It keeps every request it was sent.
import http from 'node:http';

export async function fakeClaude(replies, { slow = 0 } = {}) {
  const asked = [];
  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const c of req) body += c;
    asked.push({ headers: req.headers, ...JSON.parse(body) });
    const reply = typeof replies === 'function' ? replies(asked.at(-1)) : replies.shift() ?? 'Out of replies.';
    if (reply.status) {
      res.writeHead(reply.status, { 'content-type': 'application/json', 'x-should-retry': 'false' });
      return res.end(JSON.stringify({ type: 'error', error: { type: 'x', message: 'made up' } }));
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const send = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
    const parts = [reply].flat();
    send('message_start', { message: { id: `msg_${asked.length}`, type: 'message', role: 'assistant', model: 'fake', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } });
    for (const [index, p] of parts.entries()) {
      if (p.stop) continue;
      const tool = p.tool;
      send('content_block_start', { index, content_block: tool ? { type: 'tool_use', id: `toolu_${asked.length}_${index}`, name: tool, input: {} } : { type: 'text', text: '' } });
      const bits = tool ? [JSON.stringify(p.input)] : p.match(/\S+\s*/g);
      for (const b of bits) {
        if (slow) await new Promise((r) => setTimeout(r, slow));
        send('content_block_delta', { index, delta: tool ? { type: 'input_json_delta', partial_json: b } : { type: 'text_delta', text: b } });
      }
      send('content_block_stop', { index });
    }
    const stop = parts.find((p) => p.stop)?.stop ?? (parts.some((p) => p.tool) ? 'tool_use' : 'end_turn');
    send('message_delta', { delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 5 } });
    send('message_stop', {});
    res.end();
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { asked, url: `http://127.0.0.1:${server.address().port}`, close: () => { server.closeAllConnections(); server.close(); } };
}
