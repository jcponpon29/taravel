import { GoogleGenAI } from 'npm:@google/genai';
import { createClient } from 'npm:@supabase/supabase-js@2';

const MAX_PROMPT_LENGTH = 2000;
const UPSTREAM_TIMEOUT_MS = 25_000;

function getCorsHeaders(req: Request): Record<string, string> {
  const allowedOriginsEnv = Deno.env.get('ALLOWED_ORIGINS');
  const requestOrigin = req.headers.get('Origin');

  let allowOrigin = '*';
  if (allowedOriginsEnv) {
    const allowedOrigins = allowedOriginsEnv
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean);
    if (requestOrigin && allowedOrigins.includes(requestOrigin)) {
      allowOrigin = requestOrigin;
    } else if (allowedOrigins.length > 0) {
      allowOrigin = allowedOrigins[0];
    }
  }

  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}

function jsonResponse(
  body: Record<string, unknown>,
  corsHeaders: Record<string, string>,
  status = 200
) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req) => {
  const corsHeaders = getCorsHeaders(req);

  // Handle CORS preflight requests (needed for web)
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, corsHeaders, 405);
  }

  try {
    // 1. Validate authenticated user
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return jsonResponse({ error: 'Missing Authorization header' }, corsHeaders, 401);
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY');
    if (!supabaseUrl || !supabaseAnonKey) {
      return jsonResponse({ error: 'Server configuration error' }, corsHeaders, 500);
    }

    const supabaseClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const {
      data: { user },
      error: authError,
    } = await supabaseClient.auth.getUser();

    if (authError || !user) {
      return jsonResponse({ error: 'Unauthorized' }, corsHeaders, 401);
    }

    // 2. Validate request body
    const body = await req.json().catch(() => null);
    const prompt = typeof body?.prompt === 'string' ? body.prompt.trim() : '';

    if (!prompt) {
      return jsonResponse({ error: 'Prompt is required' }, corsHeaders, 400);
    }

    if (prompt.length > MAX_PROMPT_LENGTH) {
      return jsonResponse(
        { error: `Prompt must be ${MAX_PROMPT_LENGTH} characters or fewer` },
        corsHeaders,
        400
      );
    }

    // 3. Call Gemini API server-side with timeout protection
    const apiKey = Deno.env.get('GEMINI_API_KEY');
    const model = Deno.env.get('GEMINI_MODEL') || 'gemini-3.8-flash';

    if (!apiKey) {
      return jsonResponse({ error: 'AI service is not configured' }, corsHeaders, 500);
    }

    const ai = new GoogleGenAI({ apiKey });
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

    try {
      const response = await ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          abortSignal: controller.signal,
          systemInstruction:
            'You are Taravel AI, a helpful travel assistant. Provide practical, concise, well-structured travel advice and itineraries.',
        },
      });

      return jsonResponse(
        {
          text: response.text ?? '',
          model,
        },
        corsHeaders
      );
    } finally {
      clearTimeout(timeoutId);
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return jsonResponse({ error: 'AI service timed out. Please try again.' }, corsHeaders, 504);
    }
    console.error('gemini-assistant error:', err);
    return jsonResponse({ error: 'Failed to generate AI response' }, corsHeaders, 502);
  }
});