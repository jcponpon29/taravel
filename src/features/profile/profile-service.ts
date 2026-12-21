import { supabase } from '@/services/supabase';
import type { Profile, ProfileUpdate } from '@/types/database';

const PROFILE_COLUMNS =
  'id, username, full_name, avatar_url, preferred_currency, home_base, travel_style, travel_styles, passport_number, onboarding_completed, created_at, updated_at' as const;

export async function fetchProfile(userId: string): Promise<Profile | null> {
  const { data, error } = await supabase
    .from('profiles')
    .select(PROFILE_COLUMNS)
    .eq('id', userId)
    .maybeSingle();

  if (error) {
    throw new Error(error.message || 'Unable to load profile');
  }

  return data;
}

export async function upsertProfile(userId: string, payload: ProfileUpdate): Promise<Profile> {
  const { data, error } = await supabase
    .from('profiles')
    .upsert(
      {
        id: userId,
        ...payload,
      },
      { onConflict: 'id' }
    )
    .select(PROFILE_COLUMNS)
    .single();

  if (error) {
    if (error.code === '23505') {
      throw new Error('That username is already taken. Please choose another one.');
    }
    throw new Error(error.message || 'Unable to save profile changes');
  }

  return data;
}
