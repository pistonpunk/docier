const FIELD_SEPARATOR = 0x9e37;

const SEED_LOW = 0x811c9dc5;
const SEED_HIGH = 0xcbf29ce4;
const PRIME_LOW = 0x01000193;
const PRIME_HIGH = 0x5bd1e995;

const word = (value: number): string => (value >>> 0).toString(16).padStart(8, '0');

export class Hasher {
  private low = SEED_LOW;
  private high = SEED_HIGH;

  add(value: string): void {
    let low = this.low;
    let high = this.high;
    for (let index = 0; index < value.length; index += 1) {
      const code = value.charCodeAt(index);
      low = Math.imul(low ^ code, PRIME_LOW);
      high = Math.imul(high ^ code ^ (low >>> 15), PRIME_HIGH);
    }
    this.low = low;
    this.high = high;
  }

  field(value: string | number | boolean | undefined): void {
    if (value !== undefined) this.add(typeof value === 'string' ? value : String(value));
    this.low = Math.imul(this.low ^ FIELD_SEPARATOR, PRIME_LOW);
    this.high = Math.imul(this.high ^ (this.low >>> 13), PRIME_HIGH);
  }

  digest(): string {
    return `${word(this.high)}${word(this.low)}`;
  }
}
