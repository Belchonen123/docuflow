import { SigningClient } from "./SigningClient";

/** Signing uses focused chrome — AppShell hides shell via pathname rules (not a route export). */

type Props = {
  params: { token: string };
};

export default function SignPage({ params }: Props) {
  return <SigningClient token={params.token} />;
}
