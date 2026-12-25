import { expect, it } from 'vitest';
import type { GmProofMsg } from '../protocol/messages';
import { prepareAccess, signGm } from './access';
import { newGame, newPlayer } from './game';
import { GmCheck } from './gmCheck';

async function fixture() {
  const game = await prepareAccess({ ...newGame('Campaign'), players: [newPlayer('Ann')] });
  const { pin, privateKey } = game.access!;
  const id = game.players[0].id;
  const asked: { nonce: string; uuid: string }[] = [];
  let changes = 0;
  const check = new GmCheck({ room: game.room, gmId: game.gmId, id, pin }, {
    send: (msg, uuid) => { if (msg.t === 'challenge') asked.push({ nonce: msg.nonce, uuid }); },
    changed: () => { changes++; },
  });
  const answer = async (uuid: string, by = privateKey, room = game.room, asker = id, nonce = asked.at(-1)!.nonce) =>
    check.receive({ app: 'table', v: 0, from: game.gmId, t: 'gmProof', nonce: asked.at(-1)!.nonce,
      signature: await signGm(by, room, game.gmId, asker, nonce) } as GmProofMsg, uuid);
  return { game, check, asked, answer, changes: () => changes };
}

it('accepts a connection only after it signed this page\'s nonce with the pinned key', async () => {
  const { check, asked, answer, changes } = await fixture();
  check.tick('one');
  expect(asked).toHaveLength(1);
  expect(check.trusts('one')).toBe(false);
  await answer('other');
  expect(check.trusts('one') || check.trusts('other')).toBe(false);
  await answer('one');
  expect(check.trusts('one')).toBe(true);
  expect(check.refused).toBe(false);
  expect(changes()).toBe(1);
  // Trusted connections are not asked again. A reloaded GM arrives on a new one.
  for (let i = 0; i < 10; i++) check.tick('one');
  expect(asked).toHaveLength(1);
  check.tick('two');
  expect(check.trusts('one')).toBe(false);
  expect(asked.at(-1)).toMatchObject({ uuid: 'two' });
  check.tick('one');
  expect(check.trusts('one')).toBe(false);
});

it('refuses another key and answers made for another page, room or question', async () => {
  const { check, answer } = await fixture();
  const stranger = (await prepareAccess({ ...newGame('Other'), players: [newPlayer('Bob')] })).access!.privateKey;
  for (const forge of [
    () => answer('one', stranger),
    () => answer('one', undefined, 'another-room'),
    () => answer('one', undefined, undefined, 'p_someone_else'),
    () => answer('one', undefined, undefined, undefined, 'a'.repeat(24)),
  ]) {
    check.tick('one');
    await forge();
    expect(check.trusts('one')).toBe(false);
    expect(check.refused).toBe(true);
    check.tick(undefined);
    expect(check.refused).toBe(false);
  }
});

it('asks on every tick, since a question can be lost, and keeps a refusal visible meanwhile', async () => {
  const { check, asked, answer } = await fixture();
  for (let i = 0; i < 7; i++) check.tick('one');
  expect(asked).toHaveLength(7);
  // One nonce serves three ticks, so a slow answer to an earlier question still counts.
  expect(asked.map(a => a.nonce === asked[0].nonce)).toEqual([true, true, true, false, false, false, false]);
  expect(new Set(asked.map(a => a.nonce)).size).toBe(3);
  const stranger = (await prepareAccess({ ...newGame('Other'), players: [newPlayer('Bob')] })).access!.privateKey;
  await answer('one', stranger);
  expect(check.refused).toBe(true);
  for (let i = 0; i < 4; i++) check.tick('one');
  expect(check.refused).toBe(true);
  await answer('one');
  expect(check.trusts('one')).toBe(true);
  expect(check.refused).toBe(false);
});

it('reports a page that holds the GM\'s ID and never answers', async () => {
  const { check, answer, changes } = await fixture();
  for (let i = 0; i < 14; i++) check.tick('one');
  expect([check.refused, changes()]).toEqual([false, 0]);
  check.tick('one');
  expect([check.refused, changes()]).toEqual([true, 1]);
  expect(check.trusts('one')).toBe(false);
  // A real GM whose answers were slow is still accepted, and the notice goes.
  check.tick('one');
  await answer('one');
  expect([check.trusts('one'), check.refused]).toEqual([true, false]);
});
