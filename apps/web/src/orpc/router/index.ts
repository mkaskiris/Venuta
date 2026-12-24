import { event } from '#/modules/event/event.router'
import { me } from '#/modules/identity/me.router'
import { password } from '#/modules/identity/password.router'
import { profile } from '#/modules/identity/profile.router'
import { invitation } from '#/modules/organization/invitation.router'
import { member } from '#/modules/organization/member.router'
import { org } from '#/modules/organization/org.router'
import { paymentAccount } from '#/modules/organization/payment-account.router'
import { health } from './health'

export default {
  event,
  health,
  invitation,
  me,
  member,
  org,
  password,
  paymentAccount,
  profile,
}
