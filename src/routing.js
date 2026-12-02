// Every drive follows an east/west leg and a north/south leg on the block grid.
export function travel(city, a, b) {
  return (
    Math.abs(city.locations[a].x - city.locations[b].x) +
    Math.abs(city.locations[a].y - city.locations[b].y)
  );
}
export function clockLabel(minute) {
  return [Math.floor(minute / 60), Math.floor(minute % 60)]
    .map((n) => String(n).padStart(2, '0'))
    .join(':');
}
