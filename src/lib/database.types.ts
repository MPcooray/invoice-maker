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
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      business_invitations: {
        Row: {
          accepted_at: string | null
          accepted_by: string | null
          business_id: string
          created_at: string
          email: string
          expires_at: string
          id: string
          invited_by: string
          role: Database["public"]["Enums"]["business_role"]
          token: string
        }
        Insert: {
          accepted_at?: string | null
          accepted_by?: string | null
          business_id: string
          created_at?: string
          email: string
          expires_at?: string
          id?: string
          invited_by: string
          role: Database["public"]["Enums"]["business_role"]
          token?: string
        }
        Update: {
          accepted_at?: string | null
          accepted_by?: string | null
          business_id?: string
          created_at?: string
          email?: string
          expires_at?: string
          id?: string
          invited_by?: string
          role?: Database["public"]["Enums"]["business_role"]
          token?: string
        }
        Relationships: [
          {
            foreignKeyName: "business_invitations_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      business_members: {
        Row: {
          business_id: string
          created_at: string
          role: Database["public"]["Enums"]["business_role"]
          user_id: string
        }
        Insert: {
          business_id: string
          created_at?: string
          role?: Database["public"]["Enums"]["business_role"]
          user_id: string
        }
        Update: {
          business_id?: string
          created_at?: string
          role?: Database["public"]["Enums"]["business_role"]
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "business_members_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      businesses: {
        Row: {
          address: string
          created_at: string
          currency: string
          default_template_id: string
          email: string
          id: string
          name: string
          next_invoice_number: number
          payment_details: string
          updated_at: string
        }
        Insert: {
          address?: string
          created_at?: string
          currency?: string
          default_template_id?: string
          email?: string
          id?: string
          name: string
          next_invoice_number?: number
          payment_details?: string
          updated_at?: string
        }
        Update: {
          address?: string
          created_at?: string
          currency?: string
          default_template_id?: string
          email?: string
          id?: string
          name?: string
          next_invoice_number?: number
          payment_details?: string
          updated_at?: string
        }
        Relationships: []
      }
      customers: {
        Row: {
          address: string
          business_id: string
          created_at: string
          email: string
          id: string
          name: string
          updated_at: string
        }
        Insert: {
          address?: string
          business_id: string
          created_at?: string
          email?: string
          id?: string
          name: string
          updated_at?: string
        }
        Update: {
          address?: string
          business_id?: string
          created_at?: string
          email?: string
          id?: string
          name?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "customers_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      expenses: {
        Row: {
          amount_minor: number
          business_id: string
          category: string
          created_at: string
          created_by: string
          currency: string
          description: string
          expense_date: string
          id: string
          updated_at: string
        }
        Insert: {
          amount_minor: number
          business_id: string
          category?: string
          created_at?: string
          created_by: string
          currency: string
          description: string
          expense_date: string
          id?: string
          updated_at?: string
        }
        Update: {
          amount_minor?: number
          business_id?: string
          category?: string
          created_at?: string
          created_by?: string
          currency?: string
          description?: string
          expense_date?: string
          id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "expenses_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
      invoice_items: {
        Row: {
          business_id: string
          created_at: string
          description: string
          id: string
          invoice_id: string
          line_total_minor: number | null
          position: number
          quantity: number
          unit_price_minor: number
        }
        Insert: {
          business_id: string
          created_at?: string
          description: string
          id?: string
          invoice_id: string
          line_total_minor?: number | null
          position: number
          quantity: number
          unit_price_minor: number
        }
        Update: {
          business_id?: string
          created_at?: string
          description?: string
          id?: string
          invoice_id?: string
          line_total_minor?: number | null
          position?: number
          quantity?: number
          unit_price_minor?: number
        }
        Relationships: [
          {
            foreignKeyName: "invoice_items_invoice_id_business_id_fkey"
            columns: ["invoice_id", "business_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id", "business_id"]
          },
        ]
      }
      invoices: {
        Row: {
          business_address: string
          business_email: string
          business_id: string
          business_name: string
          created_at: string
          currency: string
          customer_address: string
          customer_email: string
          customer_id: string | null
          customer_name: string
          discount_bps: number
          discount_minor: number
          due_date: string
          id: string
          invoice_number: number
          issue_date: string
          notes: string
          payment_details: string
          status: Database["public"]["Enums"]["invoice_status"]
          subtotal_minor: number
          tax_bps: number
          tax_minor: number
          template_id: string
          total_minor: number
          updated_at: string
        }
        Insert: {
          business_address?: string
          business_email?: string
          business_id: string
          business_name: string
          created_at?: string
          currency: string
          customer_address?: string
          customer_email?: string
          customer_id?: string | null
          customer_name: string
          discount_bps?: number
          discount_minor?: number
          due_date: string
          id?: string
          invoice_number: number
          issue_date: string
          notes?: string
          payment_details?: string
          status?: Database["public"]["Enums"]["invoice_status"]
          subtotal_minor?: number
          tax_bps?: number
          tax_minor?: number
          template_id?: string
          total_minor?: number
          updated_at?: string
        }
        Update: {
          business_address?: string
          business_email?: string
          business_id?: string
          business_name?: string
          created_at?: string
          currency?: string
          customer_address?: string
          customer_email?: string
          customer_id?: string | null
          customer_name?: string
          discount_bps?: number
          discount_minor?: number
          due_date?: string
          id?: string
          invoice_number?: number
          issue_date?: string
          notes?: string
          payment_details?: string
          status?: Database["public"]["Enums"]["invoice_status"]
          subtotal_minor?: number
          tax_bps?: number
          tax_minor?: number
          template_id?: string
          total_minor?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "invoices_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_customer_id_business_id_fkey"
            columns: ["customer_id", "business_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id", "business_id"]
          },
        ]
      }
      payments: {
        Row: {
          amount_minor: number
          business_id: string
          created_at: string
          created_by: string
          currency: string
          id: string
          invoice_id: string
          method: Database["public"]["Enums"]["payment_method"]
          paid_at: string
          reference: string
        }
        Insert: {
          amount_minor: number
          business_id: string
          created_at?: string
          created_by: string
          currency: string
          id?: string
          invoice_id: string
          method: Database["public"]["Enums"]["payment_method"]
          paid_at: string
          reference?: string
        }
        Update: {
          amount_minor?: number
          business_id?: string
          created_at?: string
          created_by?: string
          currency?: string
          id?: string
          invoice_id?: string
          method?: Database["public"]["Enums"]["payment_method"]
          paid_at?: string
          reference?: string
        }
        Relationships: [
          {
            foreignKeyName: "payments_invoice_id_business_id_fkey"
            columns: ["invoice_id", "business_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id", "business_id"]
          },
        ]
      }
      products: {
        Row: {
          active: boolean
          business_id: string
          created_at: string
          currency: string
          description: string
          id: string
          name: string
          unit_price_minor: number
          updated_at: string
        }
        Insert: {
          active?: boolean
          business_id: string
          created_at?: string
          currency: string
          description?: string
          id?: string
          name: string
          unit_price_minor?: number
          updated_at?: string
        }
        Update: {
          active?: boolean
          business_id?: string
          created_at?: string
          currency?: string
          description?: string
          id?: string
          name?: string
          unit_price_minor?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "products_business_id_fkey"
            columns: ["business_id"]
            isOneToOne: false
            referencedRelation: "businesses"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      accept_business_invitation: {
        Args: { invite_token: string }
        Returns: {
          address: string
          created_at: string
          currency: string
          default_template_id: string
          email: string
          id: string
          name: string
          next_invoice_number: number
          payment_details: string
          updated_at: string
        }
      }
      create_business: {
        Args: { business_currency?: string; business_name: string }
        Returns: {
          address: string
          created_at: string
          currency: string
          default_template_id: string
          email: string
          id: string
          name: string
          next_invoice_number: number
          payment_details: string
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "businesses"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      create_business_invitation: {
        Args: {
          invite_email: string
          invite_role?: Database["public"]["Enums"]["business_role"]
          target_business_id: string
        }
        Returns: Database["public"]["Tables"]["business_invitations"]["Row"]
      }
      list_business_members: {
        Args: { target_business_id: string }
        Returns: {
          email: string
          joined_at: string
          role: Database["public"]["Enums"]["business_role"]
          user_id: string
        }[]
      }
      record_invoice_payment: {
        Args: {
          payment_date: string
          payment_method: Database["public"]["Enums"]["payment_method"]
          payment_reference?: string
          target_invoice_id: string
        }
        Returns: {
          amount_minor: number
          business_id: string
          created_at: string
          created_by: string
          currency: string
          id: string
          invoice_id: string
          method: Database["public"]["Enums"]["payment_method"]
          paid_at: string
          reference: string
        }
        SetofOptions: {
          from: "*"
          to: "payments"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      reopen_paid_invoice: {
        Args: { target_invoice_id: string }
        Returns: {
          business_address: string
          business_email: string
          business_id: string
          business_name: string
          created_at: string
          currency: string
          customer_address: string
          customer_email: string
          customer_id: string | null
          customer_name: string
          discount_bps: number
          discount_minor: number
          due_date: string
          id: string
          invoice_number: number
          issue_date: string
          notes: string
          payment_details: string
          status: Database["public"]["Enums"]["invoice_status"]
          subtotal_minor: number
          tax_bps: number
          tax_minor: number
          template_id: string
          total_minor: number
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "invoices"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      save_invoice: {
        Args: {
          invoice_payload: Json
          item_payload: Json
          target_business_id: string
          target_invoice_id: string
        }
        Returns: {
          business_address: string
          business_email: string
          business_id: string
          business_name: string
          created_at: string
          currency: string
          customer_address: string
          customer_email: string
          customer_id: string | null
          customer_name: string
          discount_bps: number
          discount_minor: number
          due_date: string
          id: string
          invoice_number: number
          issue_date: string
          notes: string
          payment_details: string
          status: Database["public"]["Enums"]["invoice_status"]
          subtotal_minor: number
          tax_bps: number
          tax_minor: number
          template_id: string
          total_minor: number
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "invoices"
          isOneToOne: true
          isSetofReturn: false
        }
      }
    }
    Enums: {
      business_role: "owner" | "admin" | "staff"
      invoice_status: "draft" | "sent" | "paid"
      payment_method: "cash" | "bank_transfer" | "card" | "other"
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
  public: {
    Enums: {
      business_role: ["owner", "admin", "staff"],
      invoice_status: ["draft", "sent", "paid"],
      payment_method: ["cash", "bank_transfer", "card", "other"],
    },
  },
} as const
