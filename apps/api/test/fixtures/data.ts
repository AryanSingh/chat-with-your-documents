/** Values shared by the fixture generator and the tests that check what comes back. */
const money = (n: number) => n.toLocaleString('en-US');

export const regions = Array.from({ length: 90 }, (_, i) => {
  const n = i + 1;
  return { region: `R-${n}`, q: [1, 2, 3, 4].map((q) => money(1000 + ((n * 7919 + q * 613) % 9000))) };
});

export const prices = [
  ['Free', '0', '0', '1'],
  ['Pro', '49', '490', '10'],
  ['Business', '199', '1,990', '100'],
];

export const OSPREY = 'The Osprey reserve stood at 7,315 at the close of the period.';
export const LONG_REPORT_PAGES = 160;
