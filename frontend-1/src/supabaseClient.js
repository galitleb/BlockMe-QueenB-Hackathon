import { createClient } from '@supabase/supabase-js';

const supabaseUrl = 'https://zuclegvfrrlxhbbtcryu.supabase.co';
const supabaseKey = 'sb_publishable_98iMYKLlkxcYAb4TPMwsfA_ovq32AUk';

export const supabase = createClient(supabaseUrl, supabaseKey);