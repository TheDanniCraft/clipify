"use client";
import { useEffect, useId, useState, type RefObject } from "react";
import { Description, Label } from "@heroui/react";
import { RichTextEditor, filterRichTextEditorSuggestionItems, useRichTextEditor, type RichTextEditorSuggestionItem } from "@heroui-pro/react/rich-text-editor";
import { Node, type Editor, type EditorOptions, type JSONContent } from "@tiptap/core";
import { splitRoleMentions, type DiscordRole } from "@lib/autopost";

/** A role in the text. It is saved the way Discord writes it, so the caption stays plain text. */
const RoleMention = Node.create({
	name: "roleMention",
	group: "inline",
	inline: true,
	atom: true,
	addAttributes: () => ({ id: { default: null }, label: { default: null } }),
	parseHTML: () => [{ tag: "span[data-role-mention]" }],
	renderHTML: ({ node }) => ["span", { "data-role-mention": "", class: "rounded bg-accent-soft px-1 text-accent-soft-foreground" }, `@${node.attrs.label}`],
	renderText: ({ node }) => `<@&${node.attrs.id}>`,
});
const extensions = [RoleMention];

/** Discord gets plain text, so the editor's shortcuts and pasted formatting would only look like they work. */
const editorOptions: Partial<EditorOptions> = {
	enableInputRules: false,
	enablePasteRules: false,
	editorProps: {
		handleKeyDown: (_view, event) => {
			if (!event.ctrlKey && !event.metaKey) return false;
			if (event.altKey) return /^[0-6c]$/i.test(event.key);
			return event.shiftKey ? ["Digit7", "Digit8", "Digit9", "KeyB", "KeyS"].includes(event.code) : /^[biue]$/i.test(event.key);
		},
		handlePaste: (view, event) => {
			const text = event.clipboardData?.getData("text/plain");
			return text ? view.pasteText(text) : false;
		},
	},
};

const toText = (editor: Editor) => editor.getText({ blockSeparator: "\n" });
const toDocument = (text: string, roles: DiscordRole[]): JSONContent => ({
	type: "doc",
	content: text.split("\n").map((line) => {
		const content = splitRoleMentions(line).map((part): JSONContent => (part.roleId ? { type: "roleMention", attrs: { id: part.roleId, label: roles.find((role) => role.id === part.roleId)?.name ?? "role" } } : { type: "text", text: part.text }));
		return { type: "paragraph", ...(content.length ? { content } : {}) };
	}),
});

function EditorHandle({ editorRef }: { editorRef?: RefObject<Editor | null> }) {
	const { editor } = useRichTextEditor();
	useEffect(() => {
		if (!editorRef) return;
		editorRef.current = editor;
		return () => {
			editorRef.current = null;
		};
	}, [editor, editorRef]);
	return null;
}

/** A caption in which @ offers the roles of the Discord server. */
export default function DiscordCaptionField({ value, onChange, roles, maxLength, onFocus, editorRef }: { value: string; onChange: (value: string) => void; roles: DiscordRole[]; maxLength: number; onFocus?: () => void; editorRef?: RefObject<Editor | null> }) {
	const id = useId();
	const [shown, setShown] = useState(() => ({ text: value, roles, document: toDocument(value, roles) }));
	// The text changed elsewhere or the role names arrived; typing itself keeps the editor's own document.
	if (shown.text !== value || shown.roles !== roles) setShown({ text: value, roles, document: toDocument(value, roles) });
	const items = roles.map((role): RichTextEditorSuggestionItem => ({
		id: role.id,
		title: `@${role.name}`,
		command: ({ editor, range }) =>
			editor
				.chain()
				.focus()
				.insertContentAt(range, [
					{ type: "roleMention", attrs: { id: role.id, label: role.name } },
					{ type: "text", text: " " },
				])
				.run(),
	}));
	return (
		<div className='flex min-w-0 flex-col gap-1'>
			<Label id={`${id}-label`}>Caption</Label>
			<RichTextEditor
				variant='secondary'
				aria-labelledby={`${id}-label`}
				aria-describedby={`${id}-hint`}
				placeholder=''
				value={shown.document}
				extensions={extensions}
				editorOptions={editorOptions}
				onFocus={onFocus}
				onValueChange={(document, { editor }) => {
					const text = toText(editor);
					if (text.length > maxLength) return setShown({ ...shown, document: toDocument(shown.text, roles) });
					setShown({ text, roles, document });
					onChange(text);
				}}
			>
				<RichTextEditor.Shell>
					<RichTextEditor.Content className='[&_.ProseMirror]:min-h-24 [&_p]:my-0' />
				</RichTextEditor.Shell>
				<RichTextEditor.SuggestionMenu aria-label='Roles' char='@' maxHeight={240} items={({ query }) => filterRichTextEditorSuggestionItems(items, query)} emptyContent={roles.length ? "No role with this name" : "No roles to mention. Allow everyone to mention a role in your Discord server settings."} />
				<EditorHandle editorRef={editorRef} />
			</RichTextEditor>
			<Description id={`${id}-hint`}>Type @ to mention a role. It is notified once per stream, with your best clip.</Description>
		</div>
	);
}
