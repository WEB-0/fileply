import { infer } from './_ai-inference.js';

self.onmessage = async ({data}) => {
  try {
    const output = await infer(data, progress => self.postMessage({progress}));
    self.postMessage({output}, [output.buffer]);
  } catch (e) {
    self.postMessage({error: e.message === 'No subject' ? 'subject' : 'model'});
  }
};
