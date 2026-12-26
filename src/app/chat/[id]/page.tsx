"use client";

import { useParams } from "next/navigation";
import ChatClient from "./ChatClient";

export default function ChatPage() {
  const { id } = useParams<{ id: string }>();
  return <ChatClient id={id} />;
}
