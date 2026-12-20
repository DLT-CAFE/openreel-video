import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatMessage as ChatMessageData } from "../../../stores/chat-store";
import { ChatMessage } from "./ChatMessage";

const assistantMessage = (text: string): ChatMessageData => ({
  id: "assistant-1",
  role: "assistant",
  text,
  toolCalls: [],
});

describe("ChatMessage", () => {
  const writeText = vi.fn(async () => undefined);

  beforeEach(() => {
    writeText.mockClear();
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
  });

  it("renders assistant responses as safe GitHub-flavored Markdown", () => {
    const { container } = render(
      <ChatMessage
        message={assistantMessage(
          [
            "## Changes",
            "- Added **title text**",
            "- Used `fade-in`",
            "",
            "| Clip | Result |",
            "| --- | --- |",
            "| Intro | Updated |",
            "",
            "[Open docs](https://example.com/docs)",
            "",
            "<script>window.bad = true</script>",
          ].join("\n"),
        )}
      />,
    );

    expect(screen.getByRole("heading", { name: "Changes" })).toBeInTheDocument();
    expect(screen.getByText("title text").tagName).toBe("STRONG");
    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.getByText("Updated")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open docs" })).toHaveAttribute("target", "_blank");
    expect(screen.getByRole("link", { name: "Open docs" })).toHaveAttribute(
      "rel",
      "noreferrer noopener",
    );
    expect(container.querySelector("script")).toBeNull();
  });

  it("collapses all tool calls together while keeping the reply visible", () => {
    const message = assistantMessage("Updated the clip.");
    const { rerender } = render(<ChatMessage message={message} />);
    expect(screen.queryByText(/AI activity/)).toBeNull();

    message.toolCalls.push(
      { id: "1", name: "list_clips", args: {}, status: "done" },
      { id: "2", name: "edit_clip", args: {}, status: "running" },
    );
    rerender(<ChatMessage message={message} pending />);
    const summary = screen.getByText("AI activity (2) · Working…");
    expect(screen.getByText("Updated the clip.")).toBeVisible();
    expect(screen.getByText("list_clips")).not.toBeVisible();
    fireEvent.click(summary);
    expect(screen.getByText("list_clips")).toBeVisible();
    expect(screen.getByText("edit_clip")).toBeVisible();
    fireEvent.click(summary);
    expect(screen.getByText("edit_clip")).not.toBeVisible();
  });

  it("copies fenced code blocks", async () => {
    render(<ChatMessage message={assistantMessage("```json\n{\"ok\":true}\n```")} />);

    fireEvent.click(screen.getByRole("button", { name: "Copy code" }));

    await waitFor(() => expect(writeText).toHaveBeenCalledWith('{"ok":true}'));
  });

  it("shows a pending state while waiting for the first response content", () => {
    render(<ChatMessage message={assistantMessage("")} pending />);
    expect(screen.getByRole("status")).toHaveTextContent("Thinking…");
  });

  it("renders application notices separately from model Markdown", () => {
    render(
      <ChatMessage
        message={{
          ...assistantMessage("Done."),
          notice: "The model stopped at its response limit.",
        }}
      />,
    );
    expect(screen.getByText("The model stopped at its response limit.")).toBeInTheDocument();
  });
});
