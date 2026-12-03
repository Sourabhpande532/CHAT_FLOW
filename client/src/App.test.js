import React from "react";
import "@testing-library/jest-dom";
import { render, screen, fireEvent, act, waitFor } from "@testing-library/react";
import { MessageList } from "./components/MessageList";
import Sidebar from "./components/Sidebar";
import { Chat } from "./components/chat/Chat";
import API from "./api/axiosInstance";
import { io } from "socket.io-client";

const mockSocketHandlers = {};
const mockSocket = {
  connected: true,
  connect: jest.fn(),
  disconnect: jest.fn(),
  on: jest.fn(),
  off: jest.fn(),
  emit: jest.fn(),
};

const triggerSocketEvent = (event, payload) => {
  (mockSocketHandlers[event] || []).forEach((cb) => cb(payload));
};

jest.mock("socket.io-client", () => ({
  io: jest.fn(),
}));

jest.mock("./api/axiosInstance", () => ({
  __esModule: true,
  BASE_URL: "http://localhost:5001",
  default: {
    get: jest.fn(),
    post: jest.fn(),
  },
}));

jest.mock("emoji-picker-react", () => () => <div data-testid='emoji-picker' />);

beforeEach(() => {
  localStorage.clear();
  jest.clearAllMocks();
  Object.keys(mockSocketHandlers).forEach((k) => delete mockSocketHandlers[k]);
  mockSocket.connected = true;
  mockSocket.connect.mockImplementation(() => {
    mockSocket.connected = true;
  });
  mockSocket.disconnect.mockImplementation(() => {
    mockSocket.connected = false;
  });
  mockSocket.on.mockImplementation((event, cb) => {
    if (!mockSocketHandlers[event]) mockSocketHandlers[event] = [];
    mockSocketHandlers[event].push(cb);
  });
  mockSocket.off.mockImplementation((event, cb) => {
    if (!mockSocketHandlers[event]) return;
    if (!cb) {
      delete mockSocketHandlers[event];
    } else {
      mockSocketHandlers[event] = mockSocketHandlers[event].filter((h) => h !== cb);
    }
  });
  io.mockImplementation(() => mockSocket);
  Element.prototype.scrollIntoView = jest.fn();
});

test("renders empty conversation state when no messages exist", () => {
  render(
    <MessageList
      messages={[]}
      user={{ username: "sourabh" }}
      currentChat='alex'
    />,
  );
  expect(screen.getByText(/No messages with alex yet/i)).toBeInTheDocument();
});

test("renders messages with timestamps and read receipts", () => {
  const sampleMessages = [
    {
      _id: "1",
      sender: "sourabh",
      receiver: "alex",
      message: "Hello Alex!",
      read: true,
      createdAt: "2026-11-06T10:30:00.000Z",
    },
    {
      _id: "2",
      sender: "alex",
      receiver: "sourabh",
      message: "Hi Sourabh!",
      read: false,
      createdAt: "2026-11-06T10:31:00.000Z",
    },
  ];

  render(
    <MessageList
      messages={sampleMessages}
      user={{ username: "sourabh" }}
      currentChat='alex'
    />,
  );

  expect(screen.getByText("Hello Alex!")).toBeInTheDocument();
  expect(screen.getByText("Hi Sourabh!")).toBeInTheDocument();
  expect(screen.getByText("✔✔")).toBeInTheDocument();
});

test("renders sidebar contacts and logout button", () => {
  const users = [{ _id: "u1", username: "alex" }];
  render(
    <Sidebar
      users={users}
      totalUsersCount={1}
      loadingUsers={false}
      currentChat={null}
      fetchMessages={() => {}}
      onResetChat={() => {}}
      avatarLetter={(n) => n[0].toUpperCase()}
      user={{ username: "sourabh" }}
      onLogout={() => {}}
    />,
  );

  expect(screen.getByText("alex")).toBeInTheDocument();
  expect(screen.getByText("sourabh")).toBeInTheDocument();
});

test("clicking ChatFlow brand in sidebar triggers redirect callback", () => {
  const handleRedirect = jest.fn();
  render(
    <Sidebar
      users={[]}
      totalUsersCount={0}
      loadingUsers={false}
      currentChat='alex'
      fetchMessages={() => {}}
      onResetChat={handleRedirect}
      avatarLetter={(n) => n[0].toUpperCase()}
      user={{ username: "sourabh" }}
      onLogout={() => {}}
    />,
  );

  const brandBtn = screen.getByTitle("ChatFlow Home");
  fireEvent.click(brandBtn);
  expect(handleRedirect).toHaveBeenCalledTimes(1);
});

test("shows Offline for users who are not logged in and Online when connected", async () => {
  API.get.mockImplementation((url) => {
    if (url === "/users") {
      return Promise.resolve({
        data: [{ _id: "u1", username: "alex" }],
      });
    }
    if (url === "/messages") {
      return Promise.resolve({ data: [] });
    }
    return Promise.resolve({ data: [] });
  });

  render(<Chat user={{ username: "sourabh" }} />);

  const [alexContact] = await screen.findAllByText("alex");
  fireEvent.click(alexContact);

  await waitFor(() => {
    expect(screen.getByText("● Offline")).toBeInTheDocument();
  });
  expect(screen.queryByText("● Online")).not.toBeInTheDocument();

  act(() => {
    triggerSocketEvent("online_users", ["sourabh", "alex"]);
  });

  await waitFor(() => {
    expect(screen.getByText("● Online")).toBeInTheDocument();
  });

  act(() => {
    triggerSocketEvent("online_users", ["sourabh"]);
  });

  expect(screen.getByText("● Offline")).toBeInTheDocument();
});

test("displays newly logged-in user name in sidebar when they send a message", async () => {
  API.get.mockImplementation((url) => {
    if (url === "/users") {
      return Promise.resolve({
        data: [{ _id: "u1", username: "alex" }],
      });
    }
    return Promise.resolve({ data: [] });
  });

  render(<Chat user={{ username: "sourabh" }} />);

  await screen.findAllByText("alex");
  expect(screen.queryByText("rahul")).not.toBeInTheDocument();

  await act(async () => {
    triggerSocketEvent("receive_message", {
      _id: "m1",
      sender: "rahul",
      receiver: "sourabh",
      message: "Hello Sourabh!",
      createdAt: "2026-12-03T10:00:00.000Z",
      read: false,
    });
  });

  const rahulMatches = screen.getAllByText("rahul");
  expect(rahulMatches.length).toBeGreaterThanOrEqual(1);
  expect(screen.getByText("Hello Sourabh!")).toBeInTheDocument();
  expect(screen.getByLabelText("1 unread messages")).toBeInTheDocument();
});

test("adds newly registered user via user_registered and ignores invalid/self/empty payloads", async () => {
  API.get.mockResolvedValue({ data: [{ _id: "u1", username: "alex" }] });

  render(<Chat user={{ username: "sourabh" }} />);
  await screen.findAllByText("alex");

  act(() => {
    triggerSocketEvent("user_registered", null);
    triggerSocketEvent("user_registered", { username: "   " });
    triggerSocketEvent("user_registered", { _id: "self", username: "sourabh" });
    triggerSocketEvent("online_users", null);
    triggerSocketEvent("receive_message", { sender: "sourabh" });
    triggerSocketEvent("user_registered", { _id: "u2", username: "priya" });
  });

  expect(screen.getAllByText("priya").length).toBeGreaterThanOrEqual(1);
  expect(
    screen.queryByText("sourabh", { selector: ".chat-user-name" }),
  ).not.toBeInTheDocument();
});

test("preserves new user on failed API call and slow network and ignores empty message send", async () => {
  let resolveSlowUsers;
  const slowPromise = new Promise((resolve) => {
    resolveSlowUsers = resolve;
  });

  API.get
    .mockImplementationOnce(() => slowPromise)
    .mockRejectedValueOnce(new Error("Network error"));

  render(<Chat user={{ username: "sourabh" }} />);

  await act(async () => {
    triggerSocketEvent("receive_message", {
      _id: "m2",
      sender: "neha",
      receiver: "sourabh",
      message: "Hi from slow network",
      createdAt: "2026-12-03T10:05:00.000Z",
      read: false,
    });
  });

  expect(screen.getAllByText("neha").length).toBeGreaterThanOrEqual(1);

  await act(async () => {
    resolveSlowUsers({ data: [{ _id: "u1", username: "alex" }] });
  });

  expect(screen.getAllByText("alex").length).toBeGreaterThanOrEqual(1);
  expect(screen.getAllByText("neha").length).toBeGreaterThanOrEqual(1);

  const [nehaRow] = screen.getAllByText("neha");
  await act(async () => {
    fireEvent.click(nehaRow);
  });

  const input = screen.getByPlaceholderText("Message neha…");
  fireEvent.change(input, { target: { value: "   " } });
  const sendBtn = screen.getByLabelText("Send message");
  expect(sendBtn).toBeDisabled();
  fireEvent.keyDown(input, { key: "Enter", shiftKey: false });
  expect(mockSocket.emit).not.toHaveBeenCalledWith(
    "send_message",
    expect.anything(),
  );
});

test("keeps socket connected in React StrictMode and emits user_offline on logout", async () => {
  API.get.mockResolvedValue({ data: [{ _id: "u1", username: "alex" }] });
  const onLogout = jest.fn();

  render(
    <React.StrictMode>
      <Chat user={{ username: "sourabh" }} onLogout={onLogout} />
    </React.StrictMode>,
  );

  await screen.findAllByText("alex");
  expect(mockSocket.connected).toBe(true);
  expect(mockSocket.emit).toHaveBeenCalledWith("user_online", "sourabh");

  const logoutButtons = screen.getAllByLabelText("Log out");
  fireEvent.click(logoutButtons[0]);

  expect(mockSocket.emit).toHaveBeenCalledWith("user_offline");
  expect(mockSocket.disconnect).toHaveBeenCalled();
  expect(onLogout).toHaveBeenCalled();
});
