import { supabase } from '@/services/supabase';

export interface GeminiResponse {
    text: string;
    model: string;
}

export async function askGeminiAssistant(prompt: string): Promise<GeminiResponse> {
    const { data, error } = await supabase.functions.invoke<GeminiResponse>('gemini-assistant', {
        body: { prompt },
    });

    if (error) {
        throw error;
    }

    if (!data) {
        throw new Error('No response received from Gemini assistant');
    }

    return data;
}