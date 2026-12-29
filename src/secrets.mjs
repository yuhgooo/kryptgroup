// Passwords, keys and card numbers have no place in notes, which are plain files and are read by the AI later on.

const NAMED = String.raw`(?:pass(?:word|code|phrase)|passwor[dt]|mot de passe|contraseña|recovery code|backup code|routing number|pin(?: code| number)?|api[ -]?key|secret key|access token|security code|cvv|cvc|social security number|ssn)`;
const VALUE = new RegExp(String.raw`\b(${NAMED}\b[^.,;:=\n]{0,40}?(?:\bis\b|\bwas\b|:|=)\s*)(\S+)`, 'gi');
const SHORT = new RegExp(String.raw`\b(${NAMED}\s+)((?=[\w-]*\d)[\w-]{3,})`, 'gi'); // "pin 4829", without an "is"
const LOOKS = [
  /\beyJ[\w-]{8,}(?:\.[\w-]+)*/g,                                                  // a signed-in session
  /\b\d{3}-\d{2}-\d{4}\b/g,                                                          // social security
  /\b(?:sk|pk|rk|ghp|gho|ghs|github_pat|xox[abprs]|AKIA|AIza)[-_A-Za-z0-9]{12,}/g, // how well-known services start theirs
  /\b(?=\w*\d)(?=\w*[a-z])(?=\w*[A-Z])\w{24,}\b/g,                                  // long and random
  /(?<!\d)(?:\d[ -]?){12,18}\d(?!\d)/g,                                              // cards and bank accounts
];

// The text with every secret taken out.
export const scrub = (text) => LOOKS.reduce((t, r) => t.replace(r, '[left out]'), String(text).replace(VALUE, '$1[left out]').replace(SHORT, '$1[left out]'));

export const secret = (text) => scrub(text) !== String(text) || new RegExp(String.raw`\b(?:password|passwort|mot de passe|contraseña|passcode|passphrase|api[ -]?key|private key|cvv|cvc|(?:recovery|backup) code|(?:seed|recovery) phrase)\b`, 'i').test(text);
