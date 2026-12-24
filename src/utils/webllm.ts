// Lightweight on-demand WebLLM engine with WebGPU support
import type { MLCEngineInterface } from '@mlc-ai/web-llm';
import {
  type LocalModelOption,
  isWebGPUSupported,
  selectedLocalModel,
  isModelLoading,
  modelLoadingProgress,
  modelLoadingText,
  isModelReady,
  modelError,
  isGenerating,
  generationStatus,
  setSelectedLocalModel as setStateSelectedLocalModel,
  hasUserSelectedModel,
  DEFAULT_MODEL_F16
} from './webllmState';

export {
  type LocalModelOption,
  isWebGPUSupported,
  selectedLocalModel,
  isModelLoading,
  modelLoadingProgress,
  modelLoadingText,
  isModelReady,
  modelError,
  isGenerating,
  generationStatus
};

export const checkWebGPUAvailability = async (): Promise<boolean> => {
  if (!isWebGPUSupported()) return false;
  try {
    const adapter = await navigator.gpu?.requestAdapter();
    return !!adapter;
  } catch {
    return false;
  }
};

// Check if current device/browser WebGPU adapter supports shader-f16
export const supportsF16Shaders = async (): Promise<boolean> => {
  if (!isWebGPUSupported()) return false;
  try {
    const adapter = await navigator.gpu?.requestAdapter();
    return !!(adapter && adapter.features.has('shader-f16'));
  } catch {
    return false;
  }
};

/**
 * Upgrades the default to Gemma 3 1B when the GPU supports f16 shaders.
 * Never touches a model the user picked themselves.
 */
export const resolveDefaultModel = async (): Promise<void> => {
  if (hasUserSelectedModel()) return;
  if (await supportsF16Shaders()) selectedLocalModel.value = DEFAULT_MODEL_F16;
};

// Qwen3 / Qwen3.5 "think" first; we turn that off and strip any leftover <think> block
const isThinkingModel = (modelId: string): boolean => /^Qwen3/i.test(modelId);

export const stripThinking = (text: string): string =>
  text
    .replace(/<think>[\s\S]*?<\/think>\s*/g, '')
    .replace(/<think>[\s\S]*$/, '')
    .trimStart();

// The short list, small to large. Qwen3 4B and Gemma 4 gave the best German in our tests.
const RECOMMENDED_MODELS = ['gemma3-1b', 'Qwen3.5-0.8B', 'Qwen3.5-2B', 'gemma-4-E2B', 'Qwen3-4B'];

/** Recommended models in the build that suits the GPU: f16 needs less memory, f32 runs anywhere. */
const isRecommendedModel = (modelId: string, f16Supported: boolean): boolean =>
  RECOMMENDED_MODELS.some((family) => modelId.startsWith(family)) &&
  modelId.includes(f16Supported ? 'q4f16_1' : 'q4f32_1');

// Dynamically fetch and filter modern, active compact models from web-llm registry
export const getAvailableLocalModels = async (): Promise<LocalModelOption[]> => {
  try {
    const { prebuiltAppConfig, hasModelInCache } = await import('@mlc-ai/web-llm');
    const f16Supported = await supportsF16Shaders();
    await resolveDefaultModel();

    const filtered = prebuiltAppConfig.model_list.filter((m) => {
      const id = m.model_id;
      const vram = m.vram_required_MB || 0;

      // Exclude legacy models (RedPajama, Vicuna, WizardLM, TinyLlama, old Llama-2, Mistral-v0.2, etc.)
      const isLegacy =
        id.includes('RedPajama') ||
        id.includes('vicuna') ||
        id.includes('Wizard') ||
        id.includes('TinyLlama') ||
        id.includes('stablelm') ||
        id.includes('Llama-2') ||
        id.includes('Mistral-7B-Instruct-v0.2') ||
        id.includes('jpn') ||
        id.includes('Coder') ||
        id.includes('Math') ||
        id.includes('-1k');

      // Only modern stable lightweight architectures (excluding experimental broken wasm binaries).
      // Tested and left out: LFM2.5 350M / 1.2B (wrong German grammar explanations).
      const isModern =
        id.startsWith('Llama-3.2-1B') ||
        id.startsWith('Llama-3.2-3B') ||
        id.startsWith('Qwen2.5-0.5B') ||
        id.startsWith('Qwen2.5-1.5B') ||
        id.startsWith('Qwen2.5-3B') ||
        id.startsWith('Qwen3-0.6B') ||
        id.startsWith('Qwen3-1.7B') ||
        id.startsWith('Qwen3-4B') ||
        id.startsWith('Qwen3.5-0.8B') ||
        id.startsWith('Qwen3.5-2B') ||
        id.startsWith('gemma-2-2b') ||
        id.startsWith('gemma3-1b') ||
        id.startsWith('gemma-4-E2B') ||
        id.startsWith('Ministral-3-3B-Instruct') ||
        id.startsWith('Phi-4-mini') ||
        id.startsWith('SmolLM2-360M') ||
        id.startsWith('SmolLM2-1.7B');

      // If f16 is not supported by GPU, filter for universal 32-bit (q4f32_1)
      const isCompatibleQuant = f16Supported
        ? id.includes('q4f16_1') || id.includes('q4f32_1')
        : id.includes('q4f32_1');

      return !isLegacy && isModern && isCompatibleQuant && vram <= 3600;
    });

    const models = await Promise.all(
      filtered.map(async (m) => {
        const isF32 = m.model_id.includes('q4f32');
        const cleanName = m.model_id
          .replace(/-q[0-9]f[0-9]+.*$/, '')
          .replace(/-MLC$/, '')
          .replace(/-2512-BF16$/, '');

        // Size label from the memory needed; says nothing about answer quality
        const vram = Math.round(m.vram_required_MB || 0);
        const tag = vram <= 1100 ? 'Small' : vram <= 2300 ? 'Medium' : 'Large';

        const isCached = await hasModelInCache(m.model_id).catch(() => false);

        return {
          id: m.model_id,
          name: isF32 ? `${cleanName} (${tag} · 32-bit)` : `${cleanName} (${tag})`,
          vramMB: vram,
          isCached,
          recommended: isRecommendedModel(m.model_id, f16Supported)
        };
      })
    );

    // Sort: cached models first, then by VRAM
    return models.sort((a, b) => {
      if (a.isCached && !b.isCached) return -1;
      if (!a.isCached && b.isCached) return 1;
      return a.vramMB - b.vramMB;
    });
  } catch (err: unknown) {
    console.warn('Failed to dynamically load WebLLM model list:', err);
    return [
      {
        id: 'Qwen3.5-0.8B-q4f32_1-MLC',
        name: 'Qwen3.5-0.8B (Medium · 32-bit)',
        vramMB: 1894,
        isCached: false,
        recommended: true
      },
      {
        id: 'SmolLM2-360M-Instruct-q4f32_1-MLC',
        name: 'SmolLM2-360M-Instruct (Small · 32-bit)',
        vramMB: 580,
        isCached: false
      },
      {
        id: 'Llama-3.2-1B-Instruct-q4f32_1-MLC',
        name: 'Llama-3.2-1B-Instruct (Medium · 32-bit)',
        vramMB: 1128,
        isCached: false
      },
      {
        id: 'Qwen2.5-0.5B-Instruct-q4f32_1-MLC',
        name: 'Qwen2.5-0.5B-Instruct (Small · 32-bit)',
        vramMB: 1060,
        isCached: false
      },
      {
        id: 'SmolLM2-360M-Instruct-q4f16_1-MLC',
        name: 'SmolLM2-360M-Instruct (Small)',
        vramMB: 376,
        isCached: false
      }
    ];
  }
};

let engineInstance: MLCEngineInterface | null = null;
let pendingLoad: { modelId: string; engine: Promise<MLCEngineInterface> } | null = null;

export const unloadCurrentEngine = async (): Promise<void> => {
  if (engineInstance) {
    try {
      if (
        typeof (engineInstance as unknown as { unload?: () => Promise<void> }).unload === 'function'
      ) {
        await (engineInstance as unknown as { unload: () => Promise<void> }).unload();
      }
    } catch (e) {
      console.warn('Failed to cleanly unload WebLLM engine:', e);
    }
    engineInstance = null;
    isModelReady.value = false;
  }
};

export const setSelectedLocalModel = (modelId: string): void => {
  setStateSelectedLocalModel(modelId);
  if (engineInstance) {
    unloadCurrentEngine().catch((err) =>
      console.warn('Error unloading engine on model change:', err)
    );
  }
};

export const getWebLLMEngine = async (modelId?: string): Promise<MLCEngineInterface> => {
  if (!modelId) await resolveDefaultModel();
  const targetModel = modelId || selectedLocalModel.value;

  if (engineInstance && isModelReady.value) {
    return engineInstance;
  }
  // Asked again while loading (settings and a card): share the load instead of starting a second
  if (pendingLoad?.modelId === targetModel) return pendingLoad.engine;

  const load = { modelId: targetModel, engine: loadEngine(targetModel) };
  pendingLoad = load;
  try {
    return await load.engine;
  } finally {
    if (pendingLoad === load) pendingLoad = null;
  }
};

const loadEngine = async (targetModel: string): Promise<MLCEngineInterface> => {
  isModelLoading.value = true;
  modelLoadingProgress.value = 0;
  modelLoadingText.value = `Initializing ${targetModel}...`;
  modelError.value = null;

  try {
    const { MLCEngine, prebuiltAppConfig } = await import('@mlc-ai/web-llm');

    // Fix upstream WebLLM config conflict where Gemma 3 defines both positive context_window and sliding_window
    const customAppConfig = {
      ...prebuiltAppConfig,
      model_list: prebuiltAppConfig.model_list.map((m) => {
        if (m.model_id.includes('gemma3-1b')) {
          return {
            ...m,
            overrides: {
              ...m.overrides,
              sliding_window_size: -1
            }
          };
        }
        return m;
      })
    };

    const engine = new MLCEngine({
      appConfig: customAppConfig,
      initProgressCallback: (report) => {
        modelLoadingProgress.value = Math.round(report.progress * 100);
        modelLoadingText.value = report.text;
      }
    });

    const chatOpts = targetModel.includes('gemma3-1b') ? { sliding_window_size: -1 } : undefined;
    await engine.reload(targetModel, chatOpts);
    engineInstance = engine;

    isModelReady.value = true;
    return engineInstance;
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    modelError.value = msg;
    console.error(`Failed to load WebLLM model (${targetModel}):`, msg);
    throw err;
  } finally {
    isModelLoading.value = false;
  }
};

export const isModelCached = async (modelId?: string): Promise<boolean> => {
  const target = modelId || selectedLocalModel.value;
  try {
    const { hasModelInCache } = await import('@mlc-ai/web-llm');
    return await hasModelInCache(target);
  } catch {
    return false;
  }
};

export const deleteLocalModelFromCache = async (modelId?: string): Promise<void> => {
  const target = modelId || selectedLocalModel.value;
  try {
    const { deleteModelAllInfoInCache } = await import('@mlc-ai/web-llm');
    await deleteModelAllInfoInCache(target);
    if (engineInstance) {
      await unloadCurrentEngine();
    }
    isModelReady.value = false;
  } catch (err: unknown) {
    console.error(`Failed to delete model ${target} from cache:`, err);
    throw err;
  }
};

export const callWebLLM = async (
  promptText: string,
  systemInstruction?: string,
  onChunk?: (chunk: string, fullText: string) => void,
  signal?: AbortSignal
): Promise<string> => {
  generationStatus.value = 'Preparing model engine...';
  const engine = await getWebLLMEngine();
  if (signal?.aborted) {
    generationStatus.value = '';
    return '';
  }
  // Ends the answer early; the engine handles one at a time, so the next card would have to wait
  const interrupt = () => void engine.interruptGenerate();
  signal?.addEventListener('abort', interrupt, { once: true });

  const messages = [
    ...(systemInstruction ? [{ role: 'system' as const, content: systemInstruction }] : []),
    { role: 'user' as const, content: promptText }
  ];

  isGenerating.value = true;
  generationStatus.value = 'Thinking & compiling context...';
  const extraBody = isThinkingModel(selectedLocalModel.value)
    ? { extra_body: { enable_thinking: false } }
    : {};

  try {
    if (onChunk) {
      generationStatus.value = 'Generating response tokens...';
      const asyncChunkGenerator = await engine.chat.completions.create({
        messages,
        temperature: 0.3,
        top_p: 0.9,
        repetition_penalty: 1.18,
        max_tokens: 512,
        stream: true,
        ...extraBody
      });

      let accumulated = '';
      for await (const chunk of asyncChunkGenerator) {
        const textDelta = chunk.choices[0]?.delta?.content || '';
        if (textDelta) {
          accumulated += textDelta;
          onChunk(textDelta, stripThinking(accumulated));
        }
      }
      return stripThinking(accumulated);
    } else {
      generationStatus.value = 'Inferring response...';
      const reply = await engine.chat.completions.create({
        messages,
        temperature: 0.3,
        top_p: 0.9,
        repetition_penalty: 1.18,
        max_tokens: 512,
        ...extraBody
      });

      return stripThinking(reply.choices[0]?.message?.content || '');
    }
  } finally {
    signal?.removeEventListener('abort', interrupt);
    isGenerating.value = false;
    generationStatus.value = '';
  }
};
