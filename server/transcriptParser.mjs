/**
 * Parses Antigravity transcript.jsonl files into clean UI messages,
 * thinking blocks, and tool call timelines.
 */

function stripQuotes(val) {
  if (typeof val !== 'string') return val;
  if (val.length >= 2 && val.startsWith('"') && val.endsWith('"')) {
    try {
      return JSON.parse(val);
    } catch {
      return val.slice(1, -1);
    }
  }
  return val;
}

function cleanUserContent(raw) {
  if (!raw || typeof raw !== 'string') return '';
  const match = raw.match(/<USER_REQUEST>\s*([\s\S]*?)\s*<\/USER_REQUEST>/i);
  if (match && match[1]) {
    return match[1].trim();
  }
  return raw
    .replace(/<ADDITIONAL_METADATA>[\s\S]*?<\/ADDITIONAL_METADATA>/gi, '')
    .replace(/<USER_SETTINGS_CHANGE>[\s\S]*?<\/USER_SETTINGS_CHANGE>/gi, '')
    .trim();
}

function cleanToolOutput(raw) {
  if (!raw || typeof raw !== 'string') return '';
  const lines = raw.split('\n');
  const filtered = lines.filter(
    (l) => !l.startsWith('Created At:') && !l.startsWith('Completed At:')
  );
  return filtered.join('\n').trim();
}

export function formatModelName(modelId) {
  if (!modelId) return 'Gemini';
  const depthMap = {
    low: 'Low',
    medium: 'Medium',
    high: 'High',
    xhigh: 'Extra High',
    max: 'Max',
  };
  const baseMap = {
    'gemini-4-neon': 'Gemini 4 Neon',
    'gemini-4-carbon': 'Gemini 4 Carbon',
    'gemini-4-hydrogen': 'Gemini 4 Hydrogen',
    'gemini-4-argon': 'Gemini 4 Argon',
    'gemini-helium': 'Gemini Helium',
    'gemini-pro-orchestrator': 'Gemini Orchestrator',
    'claude-opus-5-5': 'Claude Opus 5.5',
    'claude-sonnet-5-5': 'Claude Sonnet 5.5',
    flash: 'Gemini Flash',
    flash_lite: 'Gemini Flash Lite',
    pro: 'Gemini Pro',
  };
  if (baseMap[modelId]) return baseMap[modelId];
  for (const [suffix, label] of Object.entries(depthMap)) {
    if (modelId.endsWith(`-${suffix}`)) {
      const base = modelId.slice(0, -(suffix.length + 1));
      if (baseMap[base]) {
        return `${baseMap[base]} (${label})`;
      }
    }
  }
  return modelId;
}

export function parseTranscriptJsonl(rawText) {
  const lines = rawText
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const steps = [];
  for (const line of lines) {
    try {
      steps.push(JSON.parse(line));
    } catch {
      // Ignore partial line while streaming
    }
  }

  const messages = [];
  const timeline = [];
  let currentAssistant = null;
  let pendingToolCalls = [];

  function flushAssistant() {
    if (!currentAssistant) return;
    const hasContent =
      currentAssistant.content.trim().length > 0 ||
      currentAssistant.thinking.trim().length > 0 ||
      currentAssistant.toolCalls.length > 0;
    if (hasContent) {
      messages.push(currentAssistant);
    }
    currentAssistant = null;
    pendingToolCalls = [];
  }

  for (const step of steps) {
    const type = step.type || '';
    const source = step.source || '';

    if (type === 'USER_INPUT' || source === 'USER_EXPLICIT') {
      flushAssistant();
      const text = cleanUserContent(step.content || step.text || '');
      if (text) {
        messages.push({
          id: `step_${step.step_index ?? messages.length}`,
          role: 'user',
          content: text,
          timestamp: step.created_at || null,
          stepIndex: step.step_index,
        });
      }
      continue;
    }

    if (type === 'PLANNER_RESPONSE') {
      if (!currentAssistant) {
        currentAssistant = {
          id: `step_${step.step_index ?? messages.length}`,
          role: 'assistant',
          content: '',
          thinking: '',
          toolCalls: [],
          model: formatModelName(step.model),
          timestamp: step.created_at || null,
          tokens: { input: 0, output: 0, cacheRead: 0 },
          stepIndex: step.step_index,
        };
      }

      if (step.model) {
        currentAssistant.model = formatModelName(step.model);
      }
      currentAssistant.tokens.input += Number(step.input_tokens || 0);
      currentAssistant.tokens.output += Number(step.output_tokens || 0);
      currentAssistant.tokens.cacheRead += Number(step.cache_read_tokens || 0);

      if (step.thinking && typeof step.thinking === 'string') {
        currentAssistant.thinking = currentAssistant.thinking
          ? `${currentAssistant.thinking}\n\n${step.thinking.trim()}`
          : step.thinking.trim();
      }

      const textCandidate =
        step.response || step.text || step.content || step.message || '';
      if (typeof textCandidate === 'string' && textCandidate.trim()) {
        currentAssistant.content = currentAssistant.content
          ? `${currentAssistant.content}\n\n${textCandidate.trim()}`
          : textCandidate.trim();
      }

      if (Array.isArray(step.tool_calls) && step.tool_calls.length > 0) {
        for (const tc of step.tool_calls) {
          const cleanArgs = {};
          if (tc.args && typeof tc.args === 'object') {
            for (const [k, v] of Object.entries(tc.args)) {
              cleanArgs[k] = stripQuotes(v);
            }
          }
          const callObj = {
            id: `tc_${step.step_index}_${currentAssistant.toolCalls.length}`,
            name: tc.name || 'tool',
            args: cleanArgs,
            output: '',
            status: 'done',
            timestamp: step.created_at || null,
          };
          currentAssistant.toolCalls.push(callObj);
          pendingToolCalls.push(callObj);
          timeline.push({
            stepIndex: step.step_index,
            type: 'tool_call',
            name: callObj.name,
            timestamp: step.created_at || null,
          });
        }
      }
      continue;
    }

    if (type === 'GENERIC' && currentAssistant) {
      const out = cleanToolOutput(step.content || '');
      if (pendingToolCalls.length > 0) {
        const nextCall = pendingToolCalls.shift();
        if (nextCall) {
          nextCall.output = out;
        }
      }
      continue;
    }

    // Fallback for any other assistant text step types
    if (source === 'MODEL' && step.content && typeof step.content === 'string') {
      if (!currentAssistant) {
        currentAssistant = {
          id: `step_${step.step_index ?? messages.length}`,
          role: 'assistant',
          content: '',
          thinking: '',
          toolCalls: [],
          model: formatModelName(step.model),
          timestamp: step.created_at || null,
          tokens: { input: 0, output: 0, cacheRead: 0 },
          stepIndex: step.step_index,
        };
      }
      currentAssistant.content = currentAssistant.content
        ? `${currentAssistant.content}\n\n${step.content.trim()}`
        : step.content.trim();
    }
  }

  flushAssistant();

  return {
    messages,
    timeline,
    totalSteps: steps.length,
  };
}
