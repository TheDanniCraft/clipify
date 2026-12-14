import { render, screen } from "@testing-library/react";

const captureException = jest.fn((..._args: unknown[]) => "event-1");
jest.mock("@sentry/nextjs", () => ({ captureException: (...args: unknown[]) => captureException(...args) }));
jest.mock("@components/nextErrorPage", () => ({ __esModule: true, default: ({ title, description }: { title: string; description: string }) => <section aria-label={title}>{description}</section> }));

const translationCrash = () => Object.assign(new Error("Failed to execute 'insertBefore' on 'Node': The node before which the new node is to be inserted is not a child of this node."), { name: "NotFoundError" });
const safariCrash = () => Object.assign(new Error("The object can not be found here."), { name: "NotFoundError" });

// The retry guard is time based, so each test starts well clear of the previous one's window.
let clock = 1_000_000;
const load = async () => (await import("@/app/error")).default;

beforeEach(() => {
	jest.clearAllMocks();
	clock += 60_000;
	jest.spyOn(Date, "now").mockImplementation(() => clock);
});
afterEach(() => jest.restoreAllMocks());

it.each([translationCrash, safariCrash])("remounts the page once when a browser tool rewrote React's nodes", async (crash) => {
	const ErrorPage = await load();
	const reset = jest.fn();
	const { container } = render(<ErrorPage error={crash()} reset={reset} />);
	expect(reset).toHaveBeenCalledTimes(1);
	expect(container).toBeEmptyDOMElement();
	expect(captureException).toHaveBeenCalledWith(expect.any(Error), { level: "warning", tags: { cause: "external-dom-mutation" } });
});

it("shows the error page when the same crash returns straight after a remount", async () => {
	const ErrorPage = await load();
	const reset = jest.fn();
	render(<ErrorPage error={translationCrash()} reset={reset} />).unmount();
	render(<ErrorPage error={translationCrash()} reset={reset} />);
	expect(reset).toHaveBeenCalledTimes(1);
	expect(screen.getByLabelText("We hit a small problem")).toHaveTextContent("Reference: event-1");
});

it("never retries an application error on its own", async () => {
	const ErrorPage = await load();
	const reset = jest.fn();
	const failure = new TypeError("Cannot read properties of undefined");
	render(<ErrorPage error={failure} reset={reset} />);
	expect(reset).not.toHaveBeenCalled();
	expect(screen.getByLabelText("We hit a small problem")).toBeVisible();
	expect(captureException).toHaveBeenCalledWith(failure);
});
