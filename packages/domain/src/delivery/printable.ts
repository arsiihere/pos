// ⚠️ 12 v1.5 DR-10 (03c v1.0.40): the receipt printers print ASCII only, so a delivery's address, landmark and a new
// customer's name must be printable: letters, digits, space and `.,-/#&()'":;`. Shared by the hub's check (400
// VALIDATION_FAILED message 'not_printable') and the client's ("Write this in English letters").
const PRINTABLE = /^[A-Za-z0-9 .,\-/#&()'":;]*$/;

export function isPrintableText(text: string): boolean {
  return PRINTABLE.test(text);
}
