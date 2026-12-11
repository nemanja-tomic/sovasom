import type { AnchorHTMLAttributes } from 'react';
import { navigate } from '@/shared/navigation/navigation';

export function ScreenLink({
  href,
  onClick,
  ...props
}: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  return (
    <a
      {...props}
      href={href}
      onClick={(event) => {
        onClick?.(event);
        if (
          event.defaultPrevented ||
          event.button !== 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey ||
          props.target ||
          props.download
        )
          return;
        if (
          new URL(href, window.location.origin).origin !==
          window.location.origin
        )
          return;
        event.preventDefault();
        navigate(href);
      }}
    />
  );
}
