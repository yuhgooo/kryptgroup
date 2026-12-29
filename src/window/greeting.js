// The first thing the buddy says. People write their own in settings: {name} is what it calls them, {time} is
// morning, afternoon or evening.
export const USUAL = 'Hi {name}. What do you need?';

const partOfDay = (hour) => (hour >= 5 && hour < 12 ? 'morning' : hour >= 12 && hour < 18 ? 'afternoon' : 'evening');

export function greeting(own, name, at = new Date()) {
  const called = (name ?? '').trim();
  let text = (own ?? '').trim() || USUAL;
  // With no name to say, the comma or space that led to it goes too: "Hi, {name}." is "Hi."
  if (!called) text = text.replace(/[\s,]*\{name\}/gi, '').replace(/^[\s,.!?]+/, '');
  text = text.replace(/\{name\}/gi, () => called).replace(/\{time\}/gi, partOfDay(at.getHours())).trim();
  if (!text) return greeting(USUAL, called, at);
  return text[0].toUpperCase() + text.slice(1);
}
