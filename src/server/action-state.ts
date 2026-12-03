// Shared by Server Actions and the client forms that display their result.
export type FormState = {
  status: "idle" | "success" | "error";
  message: string;
  fieldErrors: Record<string, string>;
  // What the user submitted, sent back after an error so the form keeps it.
  // Never put passwords or other secrets here.
  values: Record<string, string>;
};

export const initialFormState: FormState = {
  status: "idle",
  message: "",
  fieldErrors: {},
  values: {},
};
