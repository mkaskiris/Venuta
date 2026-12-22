const sizes = { sm: 'size-8', md: 'size-10', xl: 'size-32' }

/** The Org's logo, or nothing when it has none. Decorative, so show the name beside it. */
export function OrgLogo({
  org,
  size,
}: {
  org: { logoUrl: string | null }
  size: keyof typeof sizes
}) {
  if (!org.logoUrl) return null
  return (
    <img
      src={org.logoUrl}
      alt=""
      data-slot="org-logo"
      className={`${sizes[size]} shrink-0 object-contain`}
    />
  )
}
