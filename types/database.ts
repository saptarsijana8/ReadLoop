// Hand-written types for the ReadLoop Supabase schema (supabase/migrations/001_init.sql).

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type BookStatus = 'want_to_read' | 'reading' | 'finished';
export type ReviewInterval = 1 | 7 | 30;

export interface Database {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string;
          display_name: string | null;
          created_at: string;
        };
        Insert: {
          id: string;
          display_name?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          display_name?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      books: {
        Row: {
          id: string;
          user_id: string;
          title: string;
          author: string;
          cover_url: string | null;
          external_id: string | null;
          status: BookStatus;
          reason: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          title: string;
          author: string;
          cover_url?: string | null;
          external_id?: string | null;
          status?: BookStatus;
          reason: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          title?: string;
          author?: string;
          cover_url?: string | null;
          external_id?: string | null;
          status?: BookStatus;
          reason?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      notes: {
        Row: {
          id: string;
          user_id: string;
          book_id: string;
          content: string;
          reference: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          book_id: string;
          content: string;
          reference?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          book_id?: string;
          content?: string;
          reference?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      concepts: {
        Row: {
          id: string;
          user_id: string;
          book_id: string;
          note_id: string | null;
          title: string;
          main_idea: string;
          why_it_matters: string;
          example: string;
          practical_tip: string;
          quiz_question: string;
          quiz_options: Json;
          quiz_correct_index: number;
          quiz_explanation: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          book_id: string;
          note_id?: string | null;
          title: string;
          main_idea: string;
          why_it_matters: string;
          example: string;
          practical_tip: string;
          quiz_question: string;
          quiz_options: Json;
          quiz_correct_index: number;
          quiz_explanation: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          book_id?: string;
          note_id?: string | null;
          title?: string;
          main_idea?: string;
          why_it_matters?: string;
          example?: string;
          practical_tip?: string;
          quiz_question?: string;
          quiz_options?: Json;
          quiz_correct_index?: number;
          quiz_explanation?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      reviews: {
        Row: {
          id: string;
          user_id: string;
          concept_id: string;
          interval_days: ReviewInterval;
          due_at: string;
          answered_at: string | null;
          selected_index: number | null;
          is_correct: boolean | null;
        };
        Insert: {
          id?: string;
          user_id: string;
          concept_id: string;
          interval_days: ReviewInterval;
          due_at: string;
          answered_at?: string | null;
          selected_index?: number | null;
          is_correct?: boolean | null;
        };
        Update: {
          id?: string;
          user_id?: string;
          concept_id?: string;
          interval_days?: ReviewInterval;
          due_at?: string;
          answered_at?: string | null;
          selected_index?: number | null;
          is_correct?: boolean | null;
        };
        Relationships: [];
      };
      lesson_generations: {
        Row: {
          id: string;
          user_id: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          created_at?: string;
        };
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      book_retention: {
        Args: { book_id: string };
        Returns: {
          answered_count: number;
          correct_count: number;
          retention_percent: number | null;
        }[];
      };
      overall_retention: {
        Args: Record<PropertyKey, never>;
        Returns: {
          answered_count: number;
          correct_count: number;
          retention_percent: number | null;
        }[];
      };
      interval_retention: {
        Args: Record<PropertyKey, never>;
        Returns: {
          interval_days: number;
          answered_count: number;
          correct_count: number;
          retention_percent: number | null;
        }[];
      };
      create_concept_with_reviews: {
        Args: {
          p_book_id: string;
          p_note_id: string | null;
          p_title: string;
          p_main_idea: string;
          p_why_it_matters: string;
          p_example: string;
          p_practical_tip: string;
          p_quiz_question: string;
          p_quiz_options: Json;
          p_quiz_correct_index: number;
          p_quiz_explanation: string;
        };
        Returns: string;
      };
      answer_review: {
        Args: { p_review_id: string; p_selected_index: number };
        Returns: {
          is_correct: boolean;
          correct_index: number;
          explanation: string;
        }[];
      };
      reserve_lesson_generation: {
        Args: Record<PropertyKey, never>;
        Returns: {
          allowed: boolean;
          reservation_id: string | null;
          retry_after_seconds: number;
        }[];
      };
      release_lesson_generation: {
        Args: { p_reservation_id: string };
        Returns: boolean;
      };
      reserve_ai_usage: {
        Args: { p_kind: string };
        Returns: {
          allowed: boolean;
          reservation_id: string | null;
          retry_after_seconds: number;
        }[];
      };
      release_ai_usage: {
        Args: { p_reservation_id: string };
        Returns: boolean;
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
}

export type ProfileRow = Database['public']['Tables']['profiles']['Row'];
export type BookRow = Database['public']['Tables']['books']['Row'];
export type NoteRow = Database['public']['Tables']['notes']['Row'];
export type ConceptRow = Database['public']['Tables']['concepts']['Row'];
export type ReviewRow = Database['public']['Tables']['reviews']['Row'];
export type LessonGenerationRow = Database['public']['Tables']['lesson_generations']['Row'];

export interface RetentionStats {
  answeredCount: number;
  correctCount: number;
  retentionPercent: number | null;
}

export interface IntervalRetention extends RetentionStats {
  intervalDays: ReviewInterval;
}
