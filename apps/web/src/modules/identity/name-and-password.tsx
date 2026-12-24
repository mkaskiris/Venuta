import { profileLimits } from '@venuta/core/rules'
import { authClient } from '#/auth/auth-client'
import { TextField } from '#/components/text-field'
import { Button } from '#/components/ui/button'
import { errorMessage, isCode } from '#/lib/orpc-errors'
import { client } from '#/orpc/client'
import { m } from '#/paraglide/messages'
import { AuthForm, PasswordField, useAuthForm } from './auth-card'

/**
 * The name to start the `NameAndPassword` form with, for the Person who just signed in with a
 * code, or null when they have a password and skip it.
 */
export async function nameToFinishWith() {
  // If this fails, offer the form: the server still refuses to replace a password.
  const { data: accounts } = await authClient.listAccounts()
  if (accounts?.some(({ providerId }) => providerId === 'credential')) return null
  const me = await client.me().catch(() => null)
  // A new Profile is named after the email's local part, which is nobody's name.
  return !me || me.name === me.email.split('@')[0] ? '' : me.name
}

/** The last step of signing up: a name for the Profile, and a password or "Not now". */
export function NameAndPassword({ name, onDone }: { name: string; onDone: () => Promise<void> }) {
  const form = useAuthForm(async (data) => {
    try {
      await client.profile.update({ name: String(data.get('name')) })
    } catch (error) {
      return isCode(error, 'BAD_REQUEST') ? m.profile_name_invalid() : m.auth_something_wrong()
    }
    if (!data.has('notNow')) {
      try {
        await client.password.set({ password: String(data.get('password')) })
      } catch (error) {
        return errorMessage(error)
      }
    }
    await onDone()
    return null
  })

  return (
    <AuthForm
      form={form}
      submitLabel={m.auth_finish_save()}
      pendingLabel={m.auth_finish_saving()}
      otherAction={
        <Button
          type="submit"
          variant="link"
          name="notNow"
          formNoValidate
          className="w-full"
          disabled={form.pending}
        >
          {m.auth_finish_not_now()}
        </Button>
      }
    >
      <TextField
        name="name"
        label={m.auth_name()}
        size="lg"
        autoComplete="name"
        maxLength={profileLimits.name}
        defaultValue={name}
        required
      />
      <PasswordField isNew />
    </AuthForm>
  )
}
