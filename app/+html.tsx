import {
  ScrollViewStyleReset,
  useServerDocumentContext,
} from "expo-router/html";
import {
  Children,
  isValidElement,
  type PropsWithChildren,
  type ReactNode,
  use,
  useState,
} from "react";
import { StyleSheet } from "react-native";

// The web build's page wrapper: the same as Expo's default, except for the
// react-native-web stylesheet in <head>.
//
// Expo copies that stylesheet into each pre-built page before drawing the
// page, so it only has the styles made when the code loaded. Most screens
// here make their styles while drawing (StyleSheet.create inside the
// component, so they can follow dark mode), and those were missing: until the
// app's code finished downloading, a first visit showed half-styled pages
// (full-width login card, no colours). CompleteStyleSheet waits until the
// page has been drawn, then writes the whole stylesheet in the same place,
// with the same id, which the app's code picks up when it starts.
//
// This file is only used to build the web pages; the phone app ignores it.

// Expo's key for its stylesheet in the head nodes it hands to this wrapper.
const STYLESHEET_KEY = "rnw-style-element";

type SheetSource = {
  getSheet?: () => { id: string; textContent: string };
};

function CompleteStyleSheet({
  pageDrawn,
  original,
}: {
  pageDrawn: Promise<void>;
  original: ReactNode;
}) {
  // Waits for the rest of the page (rendered right after this) to be drawn.
  use(pageDrawn);
  const sheet = (StyleSheet as unknown as SheetSource).getSheet?.();
  if (!sheet) return original;
  return (
    <style id={sheet.id} dangerouslySetInnerHTML={{ __html: sheet.textContent }} />
  );
}

export default function Root({ children }: PropsWithChildren) {
  const { htmlAttributes, bodyAttributes, headNodes, bodyNodes } =
    useServerDocumentContext();
  // Settles on the next turn, after the whole page has been drawn in this
  // pass.
  const [pageDrawn] = useState(
    () => new Promise<void>((resolve) => setTimeout(resolve, 0)),
  );

  const head = Children.map(headNodes, (node) =>
    isValidElement(node) && node.key === STYLESHEET_KEY ? (
      <CompleteStyleSheet
        key={STYLESHEET_KEY}
        pageDrawn={pageDrawn}
        original={node}
      />
    ) : (
      node
    ),
  );

  return (
    <html lang="en" {...htmlAttributes}>
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1, shrink-to-fit=no"
        />
        <ScrollViewStyleReset />
        {head}
      </head>
      <body {...bodyAttributes}>
        {children}
        {bodyNodes}
      </body>
    </html>
  );
}
