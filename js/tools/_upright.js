// How a scanned or photographed page lies. Paper goes into a scanner on its side or upside down, too, and nothing of what the
// engine reads there is right. The picture shows whether the lines run across or down. But only the engine can tell where
// their top is, so it reads the place with the most letters first.
import { newCanvas, rotateCanvas, scaleCanvas } from '../core/image.js';

const SIDE = 620;       // pixels. The shorter side of the first copy.
const PLACE = 100;      // pixels of the copy on which letters are small. That is about ten lines.

const free = (canvas) => { canvas.width = canvas.height = 0; };
const sum = (list) => list.reduce((total, value) => total + value, 0);

/**
 * Whether the lines of a page run across or down, and where its letters are. Small letters change the darkness most while they
 * are a few pixels high. Half as large and less, they run into each other, and a line is a bar: much changes from one to the
 * next, and little along it. That is so for two lines on a photo as well as for a full page, and if the page lies askew.
 * → how much speaks for lines `across` the page and `down`, and how much changes along the `rows` and `columns` of the copy on
 *   which letters are small
 */
function linesIn(canvas) {
  const sizes = [], least = Math.min(canvas.width, canvas.height);
  let copy = canvas, scale = Math.min(1, SIDE / least);
  do {
    const next = scaleCanvas(copy, canvas.width * scale, canvas.height * scale), { width, height } = next;
    if (copy !== canvas) free(copy);
    copy = next;
    const { data } = copy.getContext('2d').getImageData(0, 0, width, height), tone = new Float32Array(width * height);
    for (let i = 0; i < tone.length; i++) tone[i] = (data[i * 4] * 3 + data[i * 4 + 1] * 6 + data[i * 4 + 2]) / 10;
    const rows = new Float64Array(height), columns = new Float64Array(width);
    for (let y = 1; y < height - 1; y++) for (let x = 1, i = y * width + 1; x < width - 1; x++, i++) {
      rows[y] += (tone[i + 1] - tone[i - 1]) ** 2;
      columns[x] += (tone[i + width] - tone[i - width]) ** 2;
    }
    sizes.push({ scale, rows, columns, across: sum(columns) / tone.length, down: sum(rows) / tone.length });
    scale /= 2;
  } while (least * scale > 7);
  free(copy);
  const changes = sizes.map(({ across, down }) => across + down), peak = changes.indexOf(Math.max(...changes));
  const clearness = ({ across, down }) => Math.abs(Math.log((across + 1) / (down + 1)));
  const [{ across, down } = sizes[peak]] = sizes.slice(peak + 1, peak + 4).sort((a, b) => clearness(b) - clearness(a));
  return { ...sizes[peak], across, down };
}

/**
 * The place with the most letters. Much changes along its lines. Along a border or a thick rule, nothing does. If the lines run
 * down, the place is cut out of the columns.
 */
function busiest(canvas, { scale, rows, columns }, isDown) {
  const changes = isDown ? columns : rows, size = Math.min(changes.length, PLACE), cut = (value) => Math.round(value / scale);
  let here = sum(changes.slice(0, size)), most = here, from = 0;
  for (let end = size; end < changes.length; end++) {
    here += changes[end] - changes[end - size];
    if (here > most) [most, from] = [here, end - size + 1];
  }
  const place = isDown ? newCanvas(cut(size), canvas.height) : newCanvas(canvas.width, cut(size)), context = place.getContext('2d');
  context.fillStyle = 'white';
  context.fillRect(0, 0, place.width, place.height);
  context.drawImage(canvas, isDown ? -cut(from) : 0, isDown ? 0 : -cut(from));
  return place;
}

/** How sure the engine is of the letters it read, up to 100. A few letters tell nothing. */
function sureOf({ lines }) {
  const words = (lines ?? []).flatMap((line) => line.words ?? []).map(({ text, confidence }) => ({ count: text?.trim().length ?? 0, confidence }));
  const count = sum(words.map((word) => word.count));
  return count < 8 ? 0 : sum(words.map((word) => word.count * word.confidence)) / count;
}

/** Read a page with `read`, which turns it clockwise by so many degrees first. `look` is for a place of it. */
async function readBest(canvas, read, look, likely, isWide) {
  const lines = linesIn(canvas), { across, down } = lines, isDown = down > across * 1.25 && !isWide;
  const turns = (isDown ? [90, 270] : across > down * 1.25 ? [180] : [180, 90, 270]).sort((a, b) => (b === likely) - (a === likely));
  // The engine is sure of most letters if they stand upright: 60 to 95. On their side or upside down, it is not: 5 to 60.
  const trial = async (turns, before) => {
    const tried = [];
    for (const turn of turns) {
      const place = busiest(canvas, lines, turn % 180 > 0), page = rotateCanvas(place, turn);
      free(place);
      tried.push({ turn, sure: sureOf(await look(page, true).finally(() => free(page))) });
      if (tried.at(-1).sure > 75) break;
    }
    const [best, next] = tried.sort((a, b) => b.sure - a.sure), lead = best.sure - Math.max(before, next?.sure ?? 0);
    return best.sure > 45 && lead > 0 ? { turn: best.turn, isClear: best.sure > 60 && lead > 20 } : undefined;
  };
  let better = isDown ? await trial(turns, 0) : turns.includes(likely) ? await trial([likely], 55) : undefined;
  if (better?.isClear) return read(better.turn);
  const lying = await read(0), sure = sureOf(lying.data);
  // Most pages are upright. Whether one stands on its head is asked only if the engine is not sure of it.
  if (!isDown && sure && sure < 60) better = await trial(turns, sure);
  if (!better || sure >= 60) return lying;
  // If the place does not tell it, the whole page does.
  const turned = await read(better.turn);
  return better.isClear || sureOf(turned.data) > Math.max(60, sure + 10) ? turned : lying;
}

/**
 * Read a page the way it stands upright. `draw` gives { page } with the canvas of it, turned clockwise by so many degrees, and
 * also gets the one that is not turned. `look` gives what the engine reads on a canvas. For a place that is only tried, it
 * gets `true`, too. `likely` is the turn of the page before, because the pages of a file often lie the same way. If a table `isWide`,
 * its cells are wider than high as it lies. Its words can stand in columns, but the lines will hardly run down.
 * → what `draw` gave for the page as it was read, with its `turn` and the `data` of the engine
 */
export async function readUpright(draw, look, likely = 0, isWide = false) {
  const lying = await draw(0), canvases = [lying.page];
  const read = async (turn) => {
    const found = turn ? await draw(turn, lying.page) : lying;
    if (turn) canvases.push(found.page);
    return { ...found, turn, data: await look(found.page) };
  };
  let found;
  try {
    return found = await readBest(lying.page, read, look, likely, isWide);
  } finally {
    for (const canvas of canvases) if (canvas !== found?.page) free(canvas);
  }
}
