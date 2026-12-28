const DEFAULT_WAIT_MILLISECONDS = 30_000;

export function scene(title, description, steps, options = {}) {
  return { title, description, steps, isFast: options.fast ?? false };
}

export function caption(text) {
  return { verb: 'caption', text };
}

// A click that navigates says so, since the router changes the URL a moment after the click.
export function click(target, options = {}) {
  return { verb: 'click', target, isNavigating: options.navigates ?? false };
}

export function type(target, text) {
  return { verb: 'type', target, text };
}

// A select in the open dialog, found by its label through the walkthrough's page parts.
export function choose(field, option) {
  return { verb: 'choose', field, option };
}

export function waitFor(target, text, options = {}) {
  return {
    verb: 'waitFor',
    target,
    text,
    isTimelapse: options.timelapse ?? false,
    timeoutMilliseconds:
      options.timeoutMilliseconds ?? DEFAULT_WAIT_MILLISECONDS,
  };
}

export function emphasis(target) {
  return { verb: 'emphasis', target };
}
