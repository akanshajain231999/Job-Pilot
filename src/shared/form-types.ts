// Shared types for SP3 form fill. FormSchema is produced in the page (read-form),
// ValueMap is produced in the background (form-mapper), and both cross the
// executeScript boundary as plain JSON, so every field here is JSON-serializable.

export type FieldType =
  | 'text' | 'email' | 'tel' | 'url' | 'textarea' | 'select'
  | 'radio' | 'checkbox' | 'date' | 'number' | 'file' | 'unknown';

export type FormFieldSchema = {
  selector: string;            // stable selector to re-find the field at fill time
  label: string;               // best human label
  name: string;                // name || id || autocomplete
  type: FieldType;
  options?: { value: string; label: string }[]; // select/radio only
  required: boolean;
};

export type FileInputSchema = { selector: string; label: string; accept: string };

export type FormSchema = {
  url: string;
  fields: FormFieldSchema[];     // excludes file inputs
  fileInputs: FileInputSchema[];
};

export type CanonicalField =
  | 'firstName' | 'lastName' | 'fullName' | 'email' | 'phone'
  | 'city' | 'state' | 'country' | 'location'
  | 'linkedin' | 'github' | 'website' | 'coverLetter';

export type ValueEntry = {
  value: string;
  source: 'profile' | 'ai';
  confidence?: number;                  // ai only, 0..1
  flagged?: 'review' | 'sensitive';     // review = low-confidence ai; sensitive = left blank
};

// keyed by FormFieldSchema.selector
export type ValueMap = Record<string, ValueEntry>;

export type FieldResult = {
  selector: string;
  label: string;
  status: 'filled' | 'skipped' | 'failed';
  reason?: string;
};

export type AttachResult = {
  kind: 'resume' | 'cover';
  status: 'attached' | 'manual';
  method?: 'input' | 'drop';
  reason?: string;
};

export type FillReport = {
  url: string;
  filled: FieldResult[];
  needsReview: FieldResult[];   // ai answers flagged 'review'
  sensitive: FieldResult[];     // EEO/salary left blank
  unfillable: FieldResult[];    // unknown/unsupported
  attachments: AttachResult[];
};
