import { it, expect, vi } from 'vitest';
import { prepareAccess } from '../state/access';
import { newGame, newPlayer } from '../state/game';
import { SeatSwitch } from './seatSwitch';

it('requires the same seat and a fresh challenge on the requesting channel before releasing', async () => {
  const game = await prepareAccess({...newGame('Test'),players:[newPlayer('A'),newPlayer('B')]});
  const devices = game.access!.rules.map(proof => new SeatSwitch({publicKey:proof.publicKey, secret:game.access!.secrets[proof.id]}));
  const [phone, stranger] = devices;
  const release = vi.fn();
  const send = vi.fn<(d:object, id:string) => boolean>(() => true);
  const request = async (device: SeatSwitch) => {
    await phone.receive({move:'request'}, 'pc', send, release);
    return device.confirm(send.mock.calls.at(-1)![0]);
  };
  const submit = (data:unknown,id = 'pc') => phone.receive(data,id,send,release);
  await submit(await request(stranger));
  const replay = await request(phone);
  await request(phone);
  await submit(replay);
  const proof = await request(phone);
  await submit(proof, 'other');
  expect(release).not.toHaveBeenCalled();
  await submit(proof);
  const receipt = {move:'received', nonce:proof!.nonce};
  await submit(receipt, 'other');
  expect(release).not.toHaveBeenCalled();
  await submit(receipt);
  await submit(receipt);
  expect(release).toHaveBeenCalledOnce();
});

it('hands the GM\'s session over only between two pages that hold the game\'s key', async () => {
  const game = await prepareAccess({...newGame('Test'),players:[newPlayer('A')]});
  const other = await prepareAccess({...newGame('Other'),players:[]});
  const identity = (g: typeof game) => ({publicKey:g.access!.pin, secret:g.access!.privateKey});
  const state = JSON.stringify({gameId:game.id, startedAt:1_800_000_000_000});
  const desk = new SeatSwitch({...identity(game), handover:() => state});
  const laptop = new SeatSwitch(identity(game));
  const stranger = new SeatSwitch(identity(other));
  const release = vi.fn();
  const sent: Record<string, unknown>[] = [];
  const send = (data: object) => { sent.push(data as Record<string, unknown>); return true; };

  // A page with another game's key gets no release and no state.
  await desk.receive({move:'request'}, 'x', send, release);
  await desk.receive(await stranger.confirm(sent.at(-1)), 'x', send, release);
  expect(release).not.toHaveBeenCalled();

  await desk.receive({move:'request'}, 'laptop', send, release);
  const nonce = sent.at(-1)!.nonce as string;
  await desk.receive(await laptop.confirm(sent.at(-1)), 'laptop', send, release);
  expect(release).not.toHaveBeenCalled();
  const offer = sent.at(-1)!;
  expect(offer).toMatchObject({move:'ready', nonce, state});
  expect(await laptop.handedOver(offer, nonce)).toBe(state);
  // The state is bound to this exchange and to the game's key.
  expect(await laptop.handedOver({...offer, state:state.replace('1800000000000', '1900000000000')}, nonce)).toBeUndefined();
  expect(await laptop.handedOver(offer, crypto.randomUUID())).toBeUndefined();
  expect(await stranger.handedOver(offer, nonce)).toBeUndefined();
  expect(await laptop.handedOver({move:'released', nonce}, nonce)).toBeUndefined();
  await desk.receive({move:'received', nonce}, 'laptop', send, release);
  expect(release).toHaveBeenCalledOnce();
});

it('requires a receipt for the same offer and keeps the original seat on a failed release', async () => {
  const game = await prepareAccess(newGame('Test'));
  let state = 'running';
  const identity = {publicKey:game.access!.pin, secret:game.access!.privateKey};
  const desk = new SeatSwitch({...identity, handover:() => state});
  const laptop = new SeatSwitch(identity);
  const release = vi.fn();
  const send = vi.fn<(d:object, id:string) => boolean>(() => true);
  const deliver = (data: unknown, from = 'laptop') => desk.receive(data, from, send, release);
  const offer = async () => {
    await deliver({move:'request'});
    const proof = await laptop.confirm(send.mock.calls.at(-1)![0]);
    await deliver(proof);
    const message = send.mock.calls.at(-1)![0];
    expect(message).toMatchObject({move:'ready', nonce:proof!.nonce});
    expect(await laptop.handedOver(message, proof!.nonce)).toBe(state);
    return {move:'received', nonce:proof!.nonce};
  };

  const stale = await offer();
  state = 'idle';
  await deliver(stale);
  const first = await offer();
  await deliver(stale);
  await deliver(first, 'other');
  expect(release).not.toHaveBeenCalled();
  send.mockReturnValueOnce(false);
  await deliver(first);
  await deliver(first);
  expect(release).not.toHaveBeenCalled();
  const retry = await offer();
  await deliver(retry);
  await deliver(retry);
  expect(release).toHaveBeenCalledOnce();
});

it('keeps the publisher active if the offer cannot be delivered', async () => {
  const game = await prepareAccess(newGame('Test'));
  const seat = new SeatSwitch({publicKey:game.access!.pin, secret:game.access!.privateKey});
  const release = vi.fn();
  const send = vi.fn<(d:object, id:string) => boolean>(() => true);
  await seat.receive({move:'request'}, 'pc', send, release);
  const proof = await seat.confirm(send.mock.calls[0][0]);
  send.mockReturnValueOnce(false);
  await seat.receive(proof, 'pc', send, release);
  expect(release).not.toHaveBeenCalled();
});
