import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { make, type ChatAckMsg, type ChatMsg, type TableChatMsg } from '../protocol/messages';
import { ChatDelivery } from './chatDelivery';

const packet = (id: string, period = 42) => make<ChatMsg>('gm', {
  t: 'chat', period, items: [{ id, from: 'gm', at: 43, name: 'GM', text: id }],
});

function setup() {
  const send = vi.fn((_p: ChatMsg | TableChatMsg, _uuid: string) => true);
  const buffered = vi.fn(() => 0);
  const out = new ChatDelivery({
    connection: () => 'connection', name: () => 'Ann', changed() {}, send, buffered,
  });
  const ack = (receipt: number, period = 42, from = 'ann') =>
    make<ChatAckMsg>(from, { t: 'chatAck', period, receipt });
  return { out, send, buffered, ack };
}

describe('chat delivery', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('only a receipt from the original seat, connection and session releases a batch', () => {
    const { out, send, ack } = setup();
    out.live('ann', 'connection', packet('one'));
    const original = send.mock.calls[0][0];
    const n = original.receipt!;
    out.confirm(ack(n, 41), 'connection');
    out.confirm(ack(n, 42, 'bob'), 'connection');
    out.confirm(ack(n), 'replacement');
    vi.advanceTimersByTime(2_000);
    expect(send.mock.calls.map(([p]) => p)).toEqual([original, original]);
    out.confirm(ack(n), 'connection');
    vi.advanceTimersByTime(30_000);
    expect(send).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('bounds unacknowledged history, lets live text through, and pauses retries under load', () => {
    const { out, send, buffered, ack } = setup();
    out.history('ann', 'connection', ['a', 'b', 'c', 'd', 'e'].map(id => packet(id)).values());
    expect(send).toHaveBeenCalledTimes(4);
    out.live('ann', 'connection', packet('live'));
    expect(send.mock.calls[4][0].items[0].text).toBe('live');
    buffered.mockReturnValue(200_000);
    vi.advanceTimersByTime(6_000);
    expect(send).toHaveBeenCalledTimes(5);
    expect(out.delayed.get('connection')).toBe('Ann');
    for (const [msg] of send.mock.calls) out.confirm(ack(msg.receipt!), 'connection');
    buffered.mockReturnValue(0);
    vi.advanceTimersByTime(500);
    expect(send.mock.calls[5][0].items[0].text).toBe('e');
    out.confirm(ack(send.mock.calls[5][0].receipt!), 'connection');
    expect(out.delayed.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('retries failed history sends but never retries idle chat', () => {
    const { out, send, ack } = setup();
    send.mockReturnValueOnce(false);
    out.history('ann', 'connection', [packet('missed')].values());
    vi.advanceTimersByTime(2_000);
    expect(send).toHaveBeenCalledTimes(2);
    out.confirm(ack(send.mock.calls[0][0].receipt!), 'connection');
    out.live('ann', 'connection', packet('idle', -42));
    vi.advanceTimersByTime(15_000);
    expect(send).toHaveBeenCalledTimes(3);
    expect(send.mock.calls[2][0].receipt).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
  });
});
