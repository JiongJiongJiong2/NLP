export const hkgaiEndpoint = 'https://api1.hkgai.net/v1';
export const hkgaiModel = 't2_hkgai-v3_fp8_1m_e7';

export function hkgaiPayload(payload: unknown) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw Error('Expected a chat request object');
  const body: Record<string, unknown> = {...payload, thinking:{type:'disabled'}, chat_template_kwargs:{enable_thinking:false, thinking:false}};
  // The gateway can return an empty public reply when disabled tools are still advertised.
  if (body.tool_choice === 'none') {
    delete body.tools;
    delete body.tool_choice;
  }
  return body;
}
