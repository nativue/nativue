// The protected routes demo's sign-in: the session, null while signed out, in memory only.
import { ref } from 'vue'

export const session = ref<{ name: string } | null>(null)
