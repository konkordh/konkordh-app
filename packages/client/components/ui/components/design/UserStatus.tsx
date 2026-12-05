import type { API } from "@stoat/lib";

export type Props = {
  /**
   * User we are dealing with
   * @default Invisible
   */
  status?: API.Presence;
};

/**
 * Overlays user status in current SVG
 */
const UserStatusGraphic = (props: Props) => {
  /**
   * Convert status to lower case
   */
  const statusLowercase = () => props.status?.toLowerCase() ?? "invisible";

  // Konkord: 30 % smaller, still in the corner (the hole
  // around it in Masks.tsx follows)
  return (
    <g transform="translate(31 31) scale(0.7) translate(-31 -31)">
      <circle
        cx="27"
        cy="27"
        r="5"
        fill={`var(--brand-presence-${statusLowercase()})`}
        mask={`url(#accessible-status-${statusLowercase()})`}
      />
    </g>
  );
};

/**
 * Stand-alone user status element
 */
export function UserStatus(props: Props & { size: string }) {
  return (
    <svg viewBox="24.7 24.7 7 7" height={props.size}>
      <UserStatusGraphic {...props} />
    </svg>
  );
}

UserStatus.Graphic = UserStatusGraphic;
