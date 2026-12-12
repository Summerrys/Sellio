// The shop's own colour on the outlet screens (Alvin, 12 Dec 2026: they follow the colour the
// merchant chose, like the shop card they open from, not Sellio's purple). themeUtils.jsx sets
// these on the page from the shop's theme; a shop without one gets Sellio's default blue.
export const SHOP = {
  fill: 'var(--color-primary-gradient, rgb(var(--color-primary)))', // buttons, the + tile
  onFill: 'rgb(var(--color-on-primary, 255 255 255))', //               words and icons on fill
  line: 'rgb(var(--color-primary))', //                                 the picked card's border, radio
  ink: 'rgb(var(--color-primary-ink, 47 104 197))', //                  the colour as words on white
  tint: 'rgb(var(--color-primary) / 0.06)', //                          the picked card's background
  tile: 'rgb(var(--color-primary) / 0.14)', //                          the picked card's icon tile
  soft: 'rgb(var(--color-primary) / 0.12)', //                          a badge's background
  edge: 'rgb(var(--color-primary) / 0.25)', //                          the plans box's border
};
