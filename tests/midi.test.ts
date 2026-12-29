import { describe, expect, it } from 'vitest';
import { led, MidiDecoder, PROFILES } from '../src/lib/midi/profiles';

const decode = (...bytes: number[]) => new MidiDecoder('flx4').decode(bytes);

describe('DDJ-FLX4 nach offizieller MIDI-Liste', () => {
  it.each([
    [[0x90, 0x0b, 0x7f], { type: 'button', deck: 1, control: 'play', down: true }],
    [[0x91, 0x0b, 0x00], { type: 'button', deck: 2, control: 'play', down: false }],
    [[0x91, 0x4d, 0x7f], { type: 'button', deck: 2, control: 'loop', down: true }],
    [[0x90, 0x51, 0x7f], { type: 'button', deck: 1, control: 'halve', down: true }],
    [[0x97, 0x00, 0x7f], { type: 'button', deck: 1, control: 'pad1', down: true }],
    [[0x99, 0x03, 0x7f], { type: 'button', deck: 2, control: 'pad4', down: true }],
    [[0x94, 0x47, 0x7f], { type: 'button', deck: 1, control: 'echo', down: true }],
    [[0x95, 0x47, 0x7f], { type: 'button', deck: 2, control: 'echo', down: true }],
    [[0x90, 0x36, 0x7f], { type: 'button', deck: 1, control: 'touch', down: true }],
    [[0xb0, 0x22, 0x3d], { type: 'turn', deck: 1, surface: 'teller', ticks: -3 }],
    [[0xb1, 0x21, 0x42], { type: 'turn', deck: 2, surface: 'rand', ticks: 2 }],
    [[0xb6, 0x40, 0x7f], { type: 'browse', ticks: -1 }],
  ])('%j', (bytes, action) => expect(decode(...bytes)).toEqual(action));

  it('setzt 14-Bit-Regler aus zwei Nachrichten zusammen', () => {
    const d = new MidiDecoder();
    d.decode([0xb1, 0x13, 0x40]);
    expect(d.decode([0xb1, 0x33, 0x00])).toMatchObject({ deck: 2, control: 'fader', value: 8192 / 16383 });
    d.decode([0xb0, 0x0f, 0x7f]);
    expect(d.decode([0xb0, 0x2f, 0x7f])).toMatchObject({ deck: 1, control: 'low', value: 1 });
  });

  it('liest Filter und Crossfader vom Mixer-Kanal', () => {
    expect(decode(0xb6, 0x17, 0x00)).toMatchObject({ deck: 1, control: 'filter', value: 0 });
    expect(decode(0xb6, 0x18, 0x7f)).toMatchObject({ deck: 2, control: 'filter', value: 1 });
    expect(decode(0xb6, 0x1f, 0x7f)).toMatchObject({ deck: 0, control: 'crossfader', value: 1 });
  });

  it('ignoriert Unbekanntes und Pads anderer Modi', () => {
    expect(decode(0x97, 0x10, 0x7f)).toBeNull();
    expect(decode(0xb6, 0x08, 0x40)).toBeNull();
    expect(decode(0xf8)).toBeNull();
  });

  it('startet den 4-Beat-Loop je Gerät mit der richtigen Taste', () => {
    const loop = { type: 'button', deck: 1, control: 'loop', down: true };
    expect(new MidiDecoder('ddj400').decode([0x90, 0x10, 0x7f])).toEqual(loop); // LOOP IN
    expect(new MidiDecoder('ddj400').decode([0x90, 0x4d, 0x7f])).toBeNull(); // RELOOP/EXIT
    expect(new MidiDecoder('flx4').decode([0x90, 0x4d, 0x7f])).toEqual(loop); // 4 BEAT/EXIT
    expect(new MidiDecoder('flx4').decode([0x90, 0x10, 0x7f])).toBeNull();
  });

  it('erkennt beide Geräte am Portnamen', () => {
    const of = (n: string) => PROFILES.find((p) => p.match.test(n))?.id;
    expect(of('DDJ-FLX4')).toBe('flx4');
    expect(of('DDJ-400 MIDI 1')).toBe('ddj400');
    expect(of('Launchpad')).toBeUndefined();
  });

  it('steuert LEDs auf der Adresse der Taste an', () => {
    expect(led.play(1, true)).toEqual([0x90, 0x0b, 0x7f]);
    expect(led.play(2, false)).toEqual([0x91, 0x0b, 0x00]);
    expect(led.pad(2, 1, true)).toEqual([0x99, 0x00, 0x7f]);
    expect(led.loop(1, true, 'ddj400')).toEqual([0x90, 0x10, 0x7f]);
  });
});
