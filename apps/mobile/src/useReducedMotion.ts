// Whether the person has asked their device for less movement. Everything that moves asks here first.
import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let live = true;
    AccessibilityInfo.isReduceMotionEnabled().then((value) => { if (live) setReduced(value); }, () => {});
    const watch = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    return () => { live = false; watch.remove(); };
  }, []);
  return reduced;
}
