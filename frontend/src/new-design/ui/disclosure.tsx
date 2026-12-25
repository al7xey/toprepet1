import type {ReactNode} from 'react';
import {Icon} from './icon';
import './disclosure.css';

/** Native details semantics with the product's shared expansion affordance. */
export function DisclosureSummary({children}:{children:ReactNode}) {
  return <summary className="trk-disclosure-summary"><span>{children}</span><Icon name="down" /></summary>;
}
