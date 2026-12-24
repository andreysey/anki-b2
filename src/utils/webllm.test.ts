import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  checkWebGPUAvailability,
  supportsF16Shaders,
  getAvailableLocalModels,
  setSelectedLocalModel,
  getWebLLMEngine,
  isModelCached,
  deleteLocalModelFromCache,
  callWebLLM,
  resolveDefaultModel,
  stripThinking
} from './webllm';
import {
  selectedLocalModel,
  isModelReady,
  modelError,
  isGenerating,
  generationStatus,
  DEFAULT_MODEL_F16,
  DEFAULT_MODEL_F32
} from './webllmState';

vi.mock('@mlc-ai/web-llm', () => {
  class MockMLCEngine {
    opts: any;
    constructor(opts: any) {
      this.opts = opts;
    }
    async reload(modelId: string, _chatOpts: any) {
      if (modelId === 'error-model') {
        throw new Error('Failed to download model weights');
      }
      if (this.opts?.initProgressCallback) {
        this.opts.initProgressCallback({ progress: 1, text: 'Model loaded' });
      }
      return true;
    }
    unload = vi.fn().mockResolvedValue(undefined);
    interruptGenerate = vi.fn();
    chat = {
      completions: {
        create: vi.fn().mockImplementation(async (params: any) => {
          if (params.stream) {
            return (async function* () {
              yield { choices: [{ delta: { content: 'chunk 1 ' } }] };
              yield { choices: [{ delta: { content: 'chunk 2' } }] };
            })();
          }
          return {
            choices: [{ message: { content: 'AI generated explanation' } }]
          };
        })
      }
    };
  }

  return {
    MLCEngine: MockMLCEngine,
    prebuiltAppConfig: {
      model_list: [
        { model_id: 'Llama-3.2-1B-Instruct-q4f32_1-MLC', vram_required_MB: 1100 },
        { model_id: 'TinyLlama-1.1B-Chat-v1.0-q4f16_1-MLC', vram_required_MB: 800 }, // legacy
        { model_id: 'Qwen2.5-0.5B-Instruct-q4f16_1-MLC', vram_required_MB: 500 },
        { model_id: 'gemma3-1b-it-q4f32_1-MLC', vram_required_MB: 1200 },
        { model_id: 'gemma-4-E2B-it-q4f16_1-MLC', vram_required_MB: 3387 },
        { model_id: 'gemma-4-E2B-it-q4f32_1-MLC', vram_required_MB: 3863 }, // too large
        { model_id: 'LFM2.5-1.2B-Instruct-q4f16_1-MLC', vram_required_MB: 1001 }, // poor German
        { model_id: 'Qwen3-4B-q4f16_1-MLC', vram_required_MB: 3432 },
        { model_id: 'Qwen3-4B-q4f32_1-MLC', vram_required_MB: 4328 } // too large
      ]
    },
    hasModelInCache: vi.fn(async (id: string) => id.includes('cached')),
    deleteModelAllInfoInCache: vi.fn(async (_id: string) => true)
  };
});

describe('webllm utils', () => {
  beforeEach(() => {
    isModelReady.value = false;
    modelError.value = null;
    isGenerating.value = false;
    generationStatus.value = '';
  });

  describe('checkWebGPUAvailability & supportsF16Shaders', () => {
    it('returns false if WebGPU navigator.gpu is missing', async () => {
      // @ts-expect-error test environment
      delete navigator.gpu;
      expect(await checkWebGPUAvailability()).toBe(false);
      expect(await supportsF16Shaders()).toBe(false);
    });

    it('checks adapter and features when navigator.gpu is present', async () => {
      const mockAdapter = {
        features: new Set(['shader-f16'])
      };
      Object.defineProperty(navigator, 'gpu', {
        value: {
          requestAdapter: vi.fn().mockResolvedValue(mockAdapter)
        },
        configurable: true
      });

      expect(await checkWebGPUAvailability()).toBe(true);
      expect(await supportsF16Shaders()).toBe(true);
    });
  });

  describe('getAvailableLocalModels', () => {
    it('filters out legacy models and sorts cached models first', async () => {
      const models = await getAvailableLocalModels();
      expect(models.length).toBeGreaterThan(0);
      // TinyLlama should be excluded
      expect(models.some((m) => m.id.includes('TinyLlama'))).toBe(false);
      // Llama 3.2 should be included
      expect(models.some((m) => m.id.includes('Llama-3.2'))).toBe(true);
    });

    it('offers the newer multilingual models but not builds over the memory limit', async () => {
      Object.defineProperty(navigator, 'gpu', {
        value: {
          requestAdapter: vi.fn().mockResolvedValue({ features: new Set(['shader-f16']) })
        },
        configurable: true
      });
      const ids = (await getAvailableLocalModels()).map((m) => m.id);
      expect(ids).toEqual(
        expect.arrayContaining(['gemma-4-E2B-it-q4f16_1-MLC', 'Qwen3-4B-q4f16_1-MLC'])
      );
      expect(ids.some((id) => id.startsWith('LFM2.5'))).toBe(false);
    });

    it('recommends only the build that suits the GPU', async () => {
      const recommendedFor = async (features: string[]) => {
        Object.defineProperty(navigator, 'gpu', {
          value: { requestAdapter: vi.fn().mockResolvedValue({ features: new Set(features) }) },
          configurable: true
        });
        return (await getAvailableLocalModels()).filter((m) => m.recommended).map((m) => m.id);
      };
      expect(await recommendedFor(['shader-f16'])).toEqual([
        'gemma-4-E2B-it-q4f16_1-MLC',
        'Qwen3-4B-q4f16_1-MLC'
      ]);
      expect(await recommendedFor([])).toEqual(['gemma3-1b-it-q4f32_1-MLC']);
    });

    it('labels models by size', async () => {
      const names = (await getAvailableLocalModels()).map((m) => m.name);
      expect(names).toContain('Llama-3.2-1B-Instruct (Small · 32-bit)');
    });

    it('leaves out builds over the memory limit', async () => {
      const ids = (await getAvailableLocalModels()).map((m) => m.id);
      expect(ids).not.toContain('gemma-4-E2B-it-q4f32_1-MLC');
      expect(ids).not.toContain('Qwen3-4B-q4f32_1-MLC');
    });
  });

  describe('setSelectedLocalModel', () => {
    it('updates selected model in state and resets engine instance', () => {
      setSelectedLocalModel('Qwen2.5-0.5B-Instruct-q4f32_1-MLC');
      expect(selectedLocalModel.value).toBe('Qwen2.5-0.5B-Instruct-q4f32_1-MLC');
    });
  });

  describe('getWebLLMEngine', () => {
    it('initializes engine successfully and sets isModelReady', async () => {
      const engine = await getWebLLMEngine('Llama-3.2-1B-Instruct-q4f32_1-MLC');
      expect(engine).toBeDefined();
      expect(isModelReady.value).toBe(true);

      // Re-call returns cached engineInstance without reload
      const cachedEngine = await getWebLLMEngine('Llama-3.2-1B-Instruct-q4f32_1-MLC');
      expect(cachedEngine).toBe(engine);
    });

    it('sets modelError when model loading fails', async () => {
      setSelectedLocalModel('error-model');
      await expect(getWebLLMEngine('error-model')).rejects.toThrow(
        'Failed to download model weights'
      );
      expect(modelError.value).toContain('Failed to download model weights');
    });
  });

  describe('cache operations', () => {
    it('checks isModelCached via web-llm helper', async () => {
      expect(await isModelCached('model-is-cached')).toBe(true);
      expect(await isModelCached('model-fresh-not-downloaded')).toBe(false);
    });

    it('deletes model from cache and resets ready state', async () => {
      isModelReady.value = true;
      await deleteLocalModelFromCache('model-cached-1');
      expect(isModelReady.value).toBe(false);
    });
  });

  describe('callWebLLM', () => {
    it('completes inference non-streaming', async () => {
      setSelectedLocalModel('Llama-3.2-1B-Instruct-q4f32_1-MLC');
      const response = await callWebLLM('Erkläre das Wort', 'You are a German tutor.');
      expect(response).toBe('AI generated explanation');
      expect(isGenerating.value).toBe(false);
    });

    it('completes inference streaming with chunk callback', async () => {
      setSelectedLocalModel('Llama-3.2-1B-Instruct-q4f32_1-MLC');
      const chunks: string[] = [];
      const onChunk = vi.fn((chunk: string) => chunks.push(chunk));

      const response = await callWebLLM('Erkläre das Wort', undefined, onChunk);
      expect(response).toBe('chunk 1 chunk 2');
      expect(onChunk).toHaveBeenCalledTimes(2);
      expect(isGenerating.value).toBe(false);
    });
  });

  describe('cancelling and sharing', () => {
    beforeEach(() => setSelectedLocalModel('Llama-3.2-1B-Instruct-q4f32_1-MLC'));

    it('stops the engine when the request is cancelled, but not after it finished', async () => {
      const engine = await getWebLLMEngine();
      const interrupt = vi.mocked(engine.interruptGenerate);
      interrupt.mockClear();
      const running = new AbortController();
      await callWebLLM('Erkläre', undefined, () => running.abort(), running.signal);
      expect(interrupt).toHaveBeenCalledOnce();

      const finished = new AbortController();
      await callWebLLM('Erkläre', undefined, undefined, finished.signal);
      finished.abort();
      expect(interrupt).toHaveBeenCalledOnce();
    });

    it('does not generate when cancelled while the model was loading', async () => {
      const engine = await getWebLLMEngine();
      const create = vi.mocked(engine.chat.completions.create);
      create.mockClear();
      expect(await callWebLLM('Erkläre', undefined, undefined, AbortSignal.abort())).toBe('');
      expect(create).not.toHaveBeenCalled();
    });

    it('loads a model once when it is requested twice at the same time', async () => {
      const [a, b] = await Promise.all([getWebLLMEngine(), getWebLLMEngine()]);
      expect(a).toBe(b);
    });
  });

  describe('default model', () => {
    const setGPU = (f16: boolean) =>
      Object.defineProperty(navigator, 'gpu', {
        value: {
          requestAdapter: vi
            .fn()
            .mockResolvedValue({ features: new Set(f16 ? ['shader-f16'] : []) })
        },
        configurable: true
      });

    beforeEach(() => {
      localStorage.clear();
      selectedLocalModel.value = DEFAULT_MODEL_F32;
    });

    it('uses multilingual defaults instead of SmolLM2', () => {
      expect(DEFAULT_MODEL_F16).toMatch(/^gemma3-1b/);
      expect(DEFAULT_MODEL_F32).toMatch(/^Qwen3\.5-0\.8B.*q4f32/);
    });

    it('upgrades to Gemma 3 when the GPU supports f16', async () => {
      setGPU(true);
      await resolveDefaultModel();
      expect(selectedLocalModel.value).toBe(DEFAULT_MODEL_F16);
    });

    it('keeps the f32 default when the GPU lacks f16', async () => {
      setGPU(false);
      await resolveDefaultModel();
      expect(selectedLocalModel.value).toBe(DEFAULT_MODEL_F32);
    });

    it("never overrides the user's own choice", async () => {
      setGPU(true);
      setSelectedLocalModel('Llama-3.2-1B-Instruct-q4f32_1-MLC');
      await resolveDefaultModel();
      expect(selectedLocalModel.value).toBe('Llama-3.2-1B-Instruct-q4f32_1-MLC');
    });
  });

  describe('thinking models', () => {
    it('strips complete and unfinished <think> blocks', () => {
      expect(stripThinking('<think>\nhmm\n</think>\n\nAntwort')).toBe('Antwort');
      expect(stripThinking('<think>still thinking')).toBe('');
      expect(stripThinking('Plain answer')).toBe('Plain answer');
    });

    it('disables thinking for Qwen3 models and cleans the output', async () => {
      setSelectedLocalModel('Qwen3.5-0.8B-q4f32_1-MLC');
      const engine = await getWebLLMEngine();
      const create = engine.chat.completions.create as unknown as ReturnType<typeof vi.fn>;
      create.mockResolvedValueOnce({
        choices: [{ message: { content: '<think></think>\n\nПояснення' } }]
      });

      const text = await callWebLLM('Erkläre das Wort');
      expect(text).toBe('Пояснення');
      expect(create).toHaveBeenLastCalledWith(
        expect.objectContaining({ extra_body: { enable_thinking: false } })
      );
    });

    it('does not send enable_thinking to other models', async () => {
      setSelectedLocalModel('Llama-3.2-1B-Instruct-q4f32_1-MLC');
      const engine = await getWebLLMEngine();
      const create = engine.chat.completions.create as unknown as ReturnType<typeof vi.fn>;

      await callWebLLM('Erkläre das Wort');
      expect(create.mock.lastCall?.[0]).not.toHaveProperty('extra_body');
    });
  });
});
