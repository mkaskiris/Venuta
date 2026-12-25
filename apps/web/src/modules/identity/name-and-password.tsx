import { profileLimits, startingProfile } from '@venuta/core/rules'
import { authClient } from '#/auth/auth-client'
import { TextField } from '#/components/text-field'
import { Button } from '#/components/ui/button'
import { errorMessage, isCode } from '#/lib/orpc-errors'
import { client } from '#/orpc/client'
import { m } from '#/paraglide/messages'
import { AuthEmailField, AuthForm, PasswordField, useAuthForm } from './auth-card'

/**
 * What `NameAndPassword` starts with for the Person who just signed in with a code sent to `email`,
 * or null for one who has a password and skips it.
 */
export async function accountToFinish(email: string) {
  const [{ data: accounts }, me] = await Promise.all([
    authClient.listAccounts(),
    client.me().catch(() => null),
  ])
  if (accounts?.some(({ providerId }) => providerId === 'credential')) return null
  if (!me) return { name: '', email }
  const placeholder = startingProfile({ name: '', email: me.email }).name
  return { name: me.name === placeholder ? '' : me.name, email: me.email }
}

export function NameAndPassword({
  account: { name, email },
  onDone,
}: {
  account: { name: string; email: string }
  onDone: () => Promise<void>
}) {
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
      {/* Right above the password, where a password manager looks for the username to save with it. */}
      <AuthEmailField autoComplete="username" defaultValue={email} readOnly />
      <PasswordField isNew />
    </AuthForm>
  )
}
