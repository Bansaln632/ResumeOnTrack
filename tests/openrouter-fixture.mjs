export const fixedModels=[
 'google/gemma-4-31b-it:free',
 'nvidia/nemotron-3.5-lightning:free',
 'liquid/lfm-3-1.7b:free'
];
const pricing={prompt:'0',completion:'0'};
const context_length=131072;
export const mockModels=[...fixedModels,'unconfigured/model:free'].reverse().map(id=>({
 id,pricing,context_length,architecture:{output_modalities:['text']},
 supported_parameters:id===fixedModels[1]?[]:['response_format']
}));
