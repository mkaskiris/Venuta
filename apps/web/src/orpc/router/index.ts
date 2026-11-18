import { event } from '#/event/event.router'
import { me } from '#/identity/me.router'
import { profile } from '#/identity/profile.router'
import { invitation } from '#/organization/invitation.router'
import { member } from '#/organization/member.router'
import { org } from '#/organization/org.router'
import { health } from './health'

export default {
  event,
  health,
  invitation,
  me,
  member,
  org,
  profile,
}
