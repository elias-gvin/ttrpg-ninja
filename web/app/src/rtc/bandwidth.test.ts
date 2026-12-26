import { expect, it } from 'vitest';
import { allocate, priority, upload, UploadBudget } from './bandwidth';

it('defaults to proportional, respects every request and redistributes unused capacity', () => {
  const pair = [{kbps:1000, recording:false}, {kbps:2000, recording:true}];
  expect(allocate(pair, 1800, priority('other'))).toEqual([600,1200]);
  expect(allocate(pair, 1800, 'call')).toEqual([1000,800]);
  expect(allocate(pair, 2800, 'recording')).toEqual([800,2000]);
  expect(allocate(pair, 4000, 'call')).toEqual([1000,2000]);
  expect(allocate(pair.slice(1), 250, 'call')).toEqual([250]);
  expect(allocate([], 0, 'call')).toEqual([]);
});

it('has no budget until the device\'s owner picks one', () => {
  expect([undefined, null, 0, '', 5001, '5000'].map(upload)).toEqual([null, null, null, null, null, null]);
  expect([1000, 2500, 5000, 10000].map(upload)).toEqual([1000, 2500, 5000, 10000]);
});

it('ignores a single spike, backs off and gradually recovers', () => {
  const u = new UploadBudget(1000);
  u.sample(true);
  expect(u.current).toBe(1000);
  u.sample(true);
  expect(u.current).toBe(750);
  for (let i=0;i<3;i++) u.sample(false);
  expect(u.current).toBe(800);
  for (let i=0;i<40;i++) u.sample(false);
  expect(u.current).toBe(1000);
});

it('one slow viewer does not shrink the budget everyone shares, a strained uplink does', async () => {
  const viewer = (fractionLost: number, roundTripTime = 0.05) =>
    ({ getStats: async () => [{ type: 'remote-inbound-rtp', fractionLost, roundTripTime }] }) as unknown as RTCPeerConnection;
  const good = () => viewer(0);
  const one = new UploadBudget(5000);
  for (let i = 0; i < 40; i++) await one.observe([viewer(0.3), good(), good(), good(), good()]);
  expect(one.current).toBe(5000);
  const half = new UploadBudget(5000);
  for (let i = 0; i < 40; i++) await half.observe([viewer(0.3), viewer(0, 0.6), good(), good()]);
  expect(half.current).toBe(5000);
  const uplink = new UploadBudget(5000);
  for (let i = 0; i < 2; i++) await uplink.observe([viewer(0.3), viewer(0, 0.6), viewer(0.2), good(), good()]);
  expect(uplink.current).toBe(3750);
  const alone = new UploadBudget(5000);
  for (let i = 0; i < 2; i++) await alone.observe([viewer(0.3)]);
  expect(alone.current).toBe(3750);
  // Connections that carry no media (a data-only recorder page, a link still opening) do not vote.
  const silent = () => ({ getStats: async () => [{ type: 'candidate-pair' }] }) as unknown as RTCPeerConnection;
  const mixed = new UploadBudget(5000);
  for (let i = 0; i < 2; i++) await mixed.observe([viewer(0.3), viewer(0.2), silent(), silent(), silent()]);
  expect(mixed.current).toBe(3750);
  // With nobody reporting there is nothing to learn: a reduced budget does not climb back.
  for (let i = 0; i < 40; i++) await mixed.observe([silent(), silent()]);
  expect(mixed.current).toBe(3750);
});
