// The kinds of site item a survey can hold, in report order. `prefix` starts each
// item's tag (P1, N2) and stays clear of D, W and O, which tag doors, windows and openings.
export const PIN_KINDS = {
  power: { name: 'Power', prefix: 'P', place: 'wall', hint: 'Quantity, voltage, circuit, dedicated or shared' },
  data: { name: 'Data', prefix: 'N', place: 'wall', hint: 'Port count, cable category, labels, where it runs to' },
  floorbox: { name: 'Floor box', prefix: 'FB', place: 'floor', hint: 'Make, size, what is in it, conduit and spare space' },
  display: { name: 'Existing display', prefix: 'TV', place: 'wall', hint: 'Make, model, size, mount, keep or remove' },
  audio: { name: 'Existing speaker or mic', prefix: 'A', place: 'ceiling', hint: 'Make, model, type, keep or remove' },
  rack: { name: 'Rack', prefix: 'R', place: 'floor', hint: 'Size, free rack units, power, cooling, access' },
  ceiling: { name: 'Ceiling', prefix: 'C', place: 'room', hint: 'Type (tile, drywall, open), grid size, space above' },
  blocking: { name: 'Blocking', prefix: 'B', place: 'wall', hint: 'Material, extent, how it was confirmed' },
  noise: { name: 'Noise source', prefix: 'S', place: 'ceiling', hint: 'What it is, when it runs, how loud' },
  glare: { name: 'Glare', prefix: 'G', place: 'wall', hint: 'Source, time of day, shades or blinds' },
};
export const PIN_PLACES = { wall: 'On a wall', floor: 'On the floor', ceiling: 'On the ceiling', room: 'Whole room' };
