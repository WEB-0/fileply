import { createGif } from './gif-encoder.js';

let encoder;
self.onmessage = ({data:{width, height, pixels, delay, last}}) => {
  encoder ??= createGif(width, height);
  encoder.addFrame(pixels, delay);
  self.postMessage(last ? encoder.finish() : null);
};
