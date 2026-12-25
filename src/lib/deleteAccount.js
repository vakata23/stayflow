/** Всички места с файлове на собственика; пътят винаги е <user id>/<файл>. Нов bucket се добавя и тук (scripts/test-delete-account.mjs го проверява). */
export const FILE_BUCKETS = ['property-images', 'cleaning-photos', 'receipts']

export async function removeAllFiles(supabase, userId) {
  for (const name of FILE_BUCKETS) {
    const bucket = supabase.storage.from(name)
    for (;;) {
      const { data, error } = await bucket.list(userId, { limit: 100 })
      if (error) throw error
      if (!data.length) break
      const { data: removed, error: removeError } = await bucket.remove(data.map((f) => `${userId}/${f.name}`))
      if (removeError) throw removeError
      if (!removed.length) throw new Error('files_not_removed')
    }
  }
}

/**
 * Изтрива акаунта на влезлия собственик. Файловете са първи: ако нещо спре по средата, акаунтът още го има и може да се опита пак.
 * Връща null при успех, 'password' при грешна парола или 'failed'.
 */
export async function deleteAccount(supabase, user, password) {
  // сървърът иска пресен вход с парола (миграция 024)
  const { error } = await supabase.auth.signInWithPassword({ email: user.email, password })
  if (error) return error.code === 'invalid_credentials' || error.message === 'Invalid login credentials' ? 'password' : 'failed'
  try {
    await removeAllFiles(supabase, user.id)
    const { error: rpcError } = await supabase.rpc('delete_my_account')
    if (rpcError) throw rpcError
  } catch {
    return 'failed'
  }
  return null
}
