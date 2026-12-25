export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18"
  }
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      // Added by hand to match migration 20261113020000_event_catalog.sql (no later migration changes its columns).
      // Signed-in users may only read it (confirmed rows); the collector writes it with the service role.
      catalog_events: {
        Row: {
          created_at: string
          derived_from: string | null
          ends_local: string | null
          game: string
          id: string
          image_url: string | null
          kind: string
          locked_at: string | null
          name: string
          name_key: string
          occurrence_key: string
          official_url: string | null
          review_note: string | null
          server_scope: string
          start_rule: string
          starts_local: string | null
          status: string
          task_preset_key: string | null
          time_basis: string
          updated_at: string
          utc_offset_minutes: number | null
          version: string
        }
        Insert: {
          created_at?: string
          derived_from?: string | null
          ends_local?: string | null
          game: string
          id?: string
          image_url?: string | null
          kind: string
          locked_at?: string | null
          name: string
          name_key: string
          occurrence_key?: string
          official_url?: string | null
          review_note?: string | null
          server_scope?: string
          start_rule?: string
          starts_local?: string | null
          status?: string
          task_preset_key?: string | null
          time_basis?: string
          updated_at?: string
          utc_offset_minutes?: number | null
          version?: string
        }
        Update: {
          created_at?: string
          derived_from?: string | null
          ends_local?: string | null
          game?: string
          id?: string
          image_url?: string | null
          kind?: string
          locked_at?: string | null
          name?: string
          name_key?: string
          occurrence_key?: string
          official_url?: string | null
          review_note?: string | null
          server_scope?: string
          start_rule?: string
          starts_local?: string | null
          status?: string
          task_preset_key?: string | null
          time_basis?: string
          updated_at?: string
          utc_offset_minutes?: number | null
          version?: string
        }
        Relationships: []
      }
      // Added by hand to match migration 20261118130000_character_images.sql (LTR-8)
      character_images: {
        Row: {
          created_at: string
          focus_x: number
          focus_y: number
          game_id: string
          id: string
          path: string
          sort_order: number
          user_id: string
        }
        Insert: {
          created_at?: string
          focus_x?: number
          focus_y?: number
          game_id: string
          id?: string
          path: string
          sort_order?: number
          user_id?: string
        }
        Update: {
          created_at?: string
          focus_x?: number
          focus_y?: number
          game_id?: string
          id?: string
          path?: string
          sort_order?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "character_images_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
        ]
      }
      completions: {
        Row: {
          amount: number
          completed_at: string
          id: string
          period_start: string
          task_id: string
          user_id: string
        }
        Insert: {
          amount?: number
          completed_at?: string
          id?: string
          period_start: string
          task_id: string
          user_id?: string
        }
        Update: {
          amount?: number
          completed_at?: string
          id?: string
          period_start?: string
          task_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "completions_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      events: {
        Row: {
          completed_at: string | null
          created_at: string
          ends_at: string
          external_id: string | null
          game_id: string
          hidden: boolean
          id: string
          image_url: string | null
          name: string
          note: string | null
          picture_path: string | null
          remind: boolean
          source: string
          starts_at: string | null
          user_id: string
        }
        Insert: {
          completed_at?: string | null
          created_at?: string
          ends_at: string
          external_id?: string | null
          game_id: string
          hidden?: boolean
          id?: string
          image_url?: string | null
          name: string
          note?: string | null
          picture_path?: string | null
          remind?: boolean
          source?: string
          starts_at?: string | null
          user_id?: string
        }
        Update: {
          completed_at?: string | null
          created_at?: string
          ends_at?: string
          external_id?: string | null
          game_id?: string
          hidden?: boolean
          id?: string
          image_url?: string | null
          name?: string
          note?: string | null
          picture_path?: string | null
          remind?: boolean
          source?: string
          starts_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "events_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
        ]
      }
      game_story: {
        Row: {
          exploration: Json
          game_id: string
          hoyolab: Json | null
          status: string
          step_key: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          exploration?: Json
          game_id: string
          hoyolab?: Json | null
          status?: string
          step_key?: string | null
          updated_at?: string
          user_id?: string
        }
        Update: {
          exploration?: Json
          game_id?: string
          hoyolab?: Json | null
          status?: string
          step_key?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      game_timers: {
        Row: {
          game_id: string
          id: string
          key: string
          max: number | null
          ready_at: string | null
          updated_at: string
          user_id: string
          value: number | null
        }
        Insert: {
          game_id: string
          id?: string
          key: string
          max?: number | null
          ready_at?: string | null
          updated_at?: string
          user_id: string
          value?: number | null
        }
        Update: {
          game_id?: string
          id?: string
          key?: string
          max?: number | null
          ready_at?: string | null
          updated_at?: string
          user_id?: string
          value?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "game_timers_game_id_fkey"
            columns: ["game_id", "user_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id", "user_id"]
          },
        ]
      }
      games: {
        Row: {
          created_at: string
          daily_reset_time: string
          icon_path: string | null
          id: string
          name: string
          notify_events: boolean
          notify_nudge: boolean
          notify_stamina: boolean
          preset_id: string | null
          preset_version: number | null
          server: string | null
          skipped_until: string | null
          sort_order: number
          task_order_customized: boolean
          timezone: string
          user_id: string
          weekly_reset_day: number
        }
        Insert: {
          created_at?: string
          daily_reset_time?: string
          icon_path?: string | null
          id?: string
          name: string
          notify_events?: boolean
          notify_nudge?: boolean
          notify_stamina?: boolean
          preset_id?: string | null
          preset_version?: number | null
          server?: string | null
          skipped_until?: string | null
          sort_order?: number
          task_order_customized?: boolean
          timezone?: string
          user_id?: string
          weekly_reset_day?: number
        }
        Update: {
          created_at?: string
          daily_reset_time?: string
          icon_path?: string | null
          id?: string
          name?: string
          notify_events?: boolean
          notify_nudge?: boolean
          notify_stamina?: boolean
          preset_id?: string | null
          preset_version?: number | null
          server?: string | null
          skipped_until?: string | null
          sort_order?: number
          task_order_customized?: boolean
          timezone?: string
          user_id?: string
          weekly_reset_day?: number
        }
        Relationships: []
      }
      notify_log: {
        Row: {
          dedupe_key: string
          id: number
          kind: string
          sent_at: string
          user_id: string
        }
        Insert: {
          dedupe_key: string
          id?: never
          kind: string
          sent_at?: string
          user_id: string
        }
        Update: {
          dedupe_key?: string
          id?: never
          kind?: string
          sent_at?: string
          user_id?: string
        }
        Relationships: []
      }
      // Added by hand to match migration 20261120100000_sync_keys.sql (STA-5). Signed-in users may read
      // these columns of their own keys and delete them; the fingerprint (key_hash) is never readable.
      play_sessions: {
        Row: {
          activities: string[]
          created_at: string
          ended_at: string
          game_id: string
          id: string
          started_at: string
          user_id: string
        }
        Insert: {
          activities?: string[]
          created_at?: string
          ended_at: string
          game_id: string
          id?: string
          started_at: string
          user_id?: string
        }
        Update: {
          activities?: string[]
          created_at?: string
          ended_at?: string
          game_id?: string
          id?: string
          started_at?: string
          user_id?: string
        }
        Relationships: []
      }
      push_subscriptions: {
        Row: { auth: string; created_at: string; endpoint: string; failures: number; id: string; label: string; last_sent_at: string | null; p256dh: string; user_id: string }
        Insert: { auth: string; created_at?: string; endpoint: string; failures?: number; id?: string; label?: string; last_sent_at?: string | null; p256dh: string; user_id?: string }
        Update: { auth?: string; created_at?: string; endpoint?: string; failures?: number; id?: string; label?: string; last_sent_at?: string | null; p256dh?: string; user_id?: string }
        Relationships: []
      }
      sync_keys: {
        Row: {
          created_at: string
          id: string
          key_hint: string
          label: string
          last_result: Json | null
          last_used_at: string | null
        }
        Insert: {
          id?: never
        }
        Update: {
          id?: never
        }
        Relationships: []
      }
      stamina_log: {
        Row: {
          cap: number
          id: number
          meter_id: string
          minutes_per_point: number
          recorded_at: string
          user_id: string
          value: number
        }
        Insert: {
          cap: number
          id?: never
          meter_id: string
          minutes_per_point: number
          recorded_at: string
          user_id: string
          value: number
        }
        Update: {
          cap?: number
          id?: never
          meter_id?: string
          minutes_per_point?: number
          recorded_at?: string
          user_id?: string
          value?: number
        }
        Relationships: [
          {
            foreignKeyName: "stamina_log_meter_id_fkey"
            columns: ["meter_id"]
            isOneToOne: false
            referencedRelation: "stamina_meters"
            referencedColumns: ["id"]
          },
        ]
      }
      stamina_meters: {
        Row: {
          cap: number
          created_at: string
          confirmed_at: string | null
          current_value: number
          fills_when_full_of: string | null
          game_id: string
          id: string
          minutes_per_point: number
          name: string
          ping_at: number | null
          preset_key: string | null
          sort_order: number
          spend_presets: number[]
          user_id: string
          value_recorded_at: string
          warn_minutes: number
        }
        Insert: {
          cap: number
          created_at?: string
          confirmed_at?: string | null
          current_value?: number
          fills_when_full_of?: string | null
          game_id: string
          id?: string
          minutes_per_point: number
          name: string
          ping_at?: number | null
          preset_key?: string | null
          sort_order?: number
          spend_presets?: number[]
          user_id?: string
          value_recorded_at?: string
          warn_minutes?: number
        }
        Update: {
          cap?: number
          created_at?: string
          confirmed_at?: string | null
          current_value?: number
          fills_when_full_of?: string | null
          game_id?: string
          id?: string
          minutes_per_point?: number
          name?: string
          ping_at?: number | null
          preset_key?: string | null
          sort_order?: number
          spend_presets?: number[]
          user_id?: string
          value_recorded_at?: string
          warn_minutes?: number
        }
        Relationships: [
          {
            foreignKeyName: "stamina_meters_fills_when_full_of_fkey"
            columns: ["fills_when_full_of"]
            isOneToOne: false
            referencedRelation: "stamina_meters"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stamina_meters_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
        ]
      }
      tasks: {
        Row: {
          archived: boolean
          category: string
          created_at: string
          cycle_anchor: string | null
          cycle_days: number | null
          cycle_ends_at: string | null
          due_at: string | null
          frequency: string
          game_id: string
          hidden: boolean
          id: string
          monthly_day: number | null
          note: string | null
          optional: boolean
          preset_key: string | null
          skipped_until: string | null
          sort_order: number
          title: string
          user_id: string
          weekly_target: number | null
        }
        Insert: {
          archived?: boolean
          category?: string
          created_at?: string
          cycle_anchor?: string | null
          cycle_days?: number | null
          cycle_ends_at?: string | null
          due_at?: string | null
          frequency?: string
          game_id: string
          hidden?: boolean
          id?: string
          monthly_day?: number | null
          note?: string | null
          optional?: boolean
          preset_key?: string | null
          skipped_until?: string | null
          sort_order?: number
          title: string
          user_id?: string
          weekly_target?: number | null
        }
        Update: {
          archived?: boolean
          category?: string
          created_at?: string
          cycle_anchor?: string | null
          cycle_days?: number | null
          cycle_ends_at?: string | null
          due_at?: string | null
          frequency?: string
          game_id?: string
          hidden?: boolean
          id?: string
          monthly_day?: number | null
          note?: string | null
          optional?: boolean
          preset_key?: string | null
          skipped_until?: string | null
          sort_order?: number
          title?: string
          user_id?: string
          weekly_target?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "tasks_game_id_fkey"
            columns: ["game_id"]
            isOneToOne: false
            referencedRelation: "games"
            referencedColumns: ["id"]
          },
        ]
      }
      user_event_state: {
        Row: {
          completed_at: string | null
          event_id: string
          hidden: boolean
          note: string | null
          picture_path: string | null
          remind: boolean
          updated_at: string
          user_id: string
        }
        Insert: {
          completed_at?: string | null
          event_id: string
          hidden?: boolean
          note?: string | null
          picture_path?: string | null
          remind?: boolean
          updated_at?: string
          user_id?: string
        }
        Update: {
          completed_at?: string | null
          event_id?: string
          hidden?: boolean
          note?: string | null
          picture_path?: string | null
          remind?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      user_settings: {
        Row: {
          created_at: string
          discord_user_id: string | null
          event_reminder_days: number
          last_event_import_at: string | null
          last_reminder_run_at: string | null
          nudge_enabled: boolean
          nudge_time: string
          quiet_end: string | null
          reminder_channel: string
          quiet_start: string | null
          reset_message_enabled: boolean
          show_web_events: boolean
          timezone: string
          user_id: string
          work_days: number[]
          work_end: string | null
          work_start: string | null
        }
        Insert: {
          created_at?: string
          discord_user_id?: string | null
          event_reminder_days?: number
          last_event_import_at?: string | null
          last_reminder_run_at?: string | null
          nudge_enabled?: boolean
          nudge_time?: string
          quiet_end?: string | null
          reminder_channel?: string
          quiet_start?: string | null
          reset_message_enabled?: boolean
          show_web_events?: boolean
          timezone?: string
          user_id?: string
          work_days?: number[]
          work_end?: string | null
          work_start?: string | null
        }
        Update: {
          created_at?: string
          discord_user_id?: string | null
          event_reminder_days?: number
          last_event_import_at?: string | null
          last_reminder_run_at?: string | null
          nudge_enabled?: boolean
          nudge_time?: string
          quiet_end?: string | null
          reminder_channel?: string
          quiet_start?: string | null
          reset_message_enabled?: boolean
          show_web_events?: boolean
          timezone?: string
          user_id?: string
          work_days?: number[]
          work_end?: string | null
          work_start?: string | null
        }
        Relationships: []
      }
    }
    Views: {
      user_events: {
        Row: {
          catalog_event_id: string | null
          completed_at: string | null
          ends_at: string | null
          game_id: string | null
          id: string | null
          image_url: string | null
          kind: string | null
          name: string | null
          note: string | null
          official_url: string | null
          origin: string | null
          own_event_id: string | null
          picture_path: string | null
          remind: boolean | null
          source: string | null
          starts_at: string | null
          user_id: string | null
        }
        Relationships: []
      }
    }
    Functions: {
      // Added by hand to match migration 20261118120000_game_sync.sql (ARC-1); p_preset is presetPayload() in games.ts
      add_game_from_preset: {
        Args: { p_preset: Json; p_sort_order: number }
        Returns: string
      }
      reorder_game_tasks: {
        Args: { p_game_id: string; p_task_ids: string[] }
        Returns: undefined
      }
      sync_game_preset: {
        Args: { p_game_id: string; p_preset: Json }
        Returns: boolean
      }
      // Added by hand to match migration 20261120100000_sync_keys.sql (STA-5)
      create_sync_key: {
        Args: { p_label: string }
        Returns: string
      }
      sync_genshin: {
        Args: {
          p_key: string; p_resin: number; p_full_in: number | null; p_commissions: boolean
          // G2-14: optional, from newer helpers
          p_bosses_left?: number | null; p_bosses_limit?: number | null
          p_realm?: number | null; p_realm_max?: number | null; p_realm_full_in?: number | null
          p_expeditions_out?: number | null; p_expeditions_max?: number | null
          p_expeditions_back?: number | null; p_expeditions_in?: number | null
          p_transformer_in?: number | null
          // G2-15: Archon Quest progress and exploration
          p_story?: Json | null; p_exploration?: Json | null
        }
        Returns: Json
      }
      // ACC-1 guest mode
      is_guest: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      leave_guest: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {},
  },
} as const
