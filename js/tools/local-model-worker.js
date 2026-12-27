self.onmessage = async ({ data: { audio, language, texts, question } }) => {
  try {
    const { env, pipeline } = await import(
      'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.6/dist/transformers.min.js'
    );
    env.allowLocalModels = false;
    env.backends.onnx.wasm.numThreads = 1;
    const progress_callback = (e) => {
      if (e.status === 'progress' && Number.isFinite(e.progress)) self.postMessage({ progress: e.progress / 200 });
    };
    const options = { dtype: 'q8', device: 'wasm', progress_callback };
    if (audio) {
      const transcribe = await pipeline('automatic-speech-recognition', 'Xenova/whisper-tiny', {
        ...options,
        revision: '5332fcc35e32a33b86612b9a57a89be7906102b1',
      });
      self.postMessage({ progress: 0.51 });
      const result = await transcribe(audio, {
        language,
        task: 'transcribe',
        return_timestamps: true,
        chunk_length_s: 28,
        stride_length_s: 4,
      });
      self.postMessage({ chunks: result.chunks });
    } else {
      const embed = await pipeline('feature-extraction', 'Xenova/multilingual-e5-small', {
        ...options,
        revision: '761b726dd34fb83930e26aab4e9ac3899aa1fa78',
      });
      const vector = async (s) => (await embed(s, { pooling: 'mean', normalize: true })).data;
      const query = await vector('query: ' + question);
      const scores = [];
      for (const [i, text] of texts.entries()) {
        const v = await vector('passage: ' + text);
        scores.push(query.reduce((s, x, k) => s + x * v[k], 0));
        self.postMessage({ progress: 0.5 + (0.5 * (i + 1)) / texts.length });
      }
      self.postMessage({ scores });
    }
  } catch (e) {
    console.error(e.message);
    self.postMessage({
      error: ['모델 파일 또는 브라우저 메모리를 확인하세요.', 'Check the model download and browser memory.'],
    });
  }
};
