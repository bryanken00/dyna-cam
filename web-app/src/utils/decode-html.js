/**
 * Decode the HTML entities the API's input sanitizer adds ("A &amp; B" → "A & B").
 *
 * CR-059: decodes exactly ONCE. The sanitizer encodes once when the text is saved, so one
 * decode gives back what was typed — a literal "&amp;" someone typed (stored as
 * "&amp;amp;") stays "&amp;". The old loop decoded until nothing changed and turned it
 * into "&". Text without an "&" is returned as it is, without touching the DOM, so
 * calling this per table cell costs a string scan.
 */
let textarea = null;

export const decodeHTML = (str) => {
  if (str == null) return "";
  const text = typeof str === "string" ? str : String(str);
  if (!text.includes("&")) return text;
  textarea ??= document.createElement("textarea");
  textarea.innerHTML = text;
  return textarea.value;
};
