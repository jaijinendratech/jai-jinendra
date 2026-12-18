export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type UserRole = "customer" | "admin";
export type CouponType = "percent" | "fixed";
export type OrderStatus =
  | "pending_payment"
  | "cod_confirmed"
  | "confirmed"
  | "ready_to_ship"
  | "dispatched"
  | "delivered"
  | "cancelled";
export type PaymentStatus = "pending" | "paid" | "failed" | "refunded";
export type PaymentMethod = "razorpay" | "cod";
export type EnquiryType = "corporate" | "newsletter" | "support";
export type EnquiryStatus = "new" | "in_progress" | "closed";
export type AttributeDataType =
  | "text"
  | "number"
  | "boolean"
  | "select"
  | "multi_select"
  | "rich_text"
  | "number_unit";
export type SellingUnit = "g" | "kg" | "pack" | "pc" | "other";

export type Database = {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string;
          phone: string | null;
          email: string | null;
          full_name: string | null;
          role: UserRole;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          phone?: string | null;
          email?: string | null;
          full_name?: string | null;
          role?: UserRole;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          phone?: string | null;
          email?: string | null;
          full_name?: string | null;
          role?: UserRole;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      categories: {
        Row: {
          id: string;
          slug: string;
          title: string;
          subtitle: string | null;
          image_url: string | null;
          sort_order: number;
          published: boolean;
          featured: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          slug: string;
          title: string;
          subtitle?: string | null;
          image_url?: string | null;
          sort_order?: number;
          published?: boolean;
          featured?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          slug?: string;
          title?: string;
          subtitle?: string | null;
          image_url?: string | null;
          sort_order?: number;
          published?: boolean;
          featured?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      subcategories: {
        Row: {
          id: string;
          category_id: string;
          slug: string;
          title: string;
          subtitle: string | null;
          image_url: string | null;
          sort_order: number;
          published: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          category_id: string;
          slug: string;
          title: string;
          subtitle?: string | null;
          image_url?: string | null;
          sort_order?: number;
          published?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          category_id?: string;
          slug?: string;
          title?: string;
          subtitle?: string | null;
          image_url?: string | null;
          sort_order?: number;
          published?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      products: {
        Row: {
          id: string;
          slug: string;
          name: string;
          description: string;
          long_description: string | null;
          category_id: string | null;
          subcategory_id: string | null;
          source_name: string | null;
          seasonal: boolean;
          spice_note: string | null;
          dietary: string[] | null;
          badge: string | null;
          tagline: string | null;
          rating: number | null;
          review_count: number | null;
          seo_title: string | null;
          seo_description: string | null;
          featured: boolean;
          bestseller: boolean;
          new_arrival: boolean;
          origin: string | null;
          shelf_life: string | null;
          ingredients: string[] | null;
          shipping_title: string | null;
          shipping_note: string | null;
          highlights: string[] | null;
          tags: string[] | null;
          sort_order: number;
          thali_image_path: string | null;
          published: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          slug: string;
          name: string;
          description?: string;
          long_description?: string | null;
          category_id?: string | null;
          subcategory_id?: string | null;
          source_name?: string | null;
          seasonal?: boolean;
          spice_note?: string | null;
          dietary?: string[] | null;
          badge?: string | null;
          tagline?: string | null;
          rating?: number | null;
          review_count?: number | null;
          seo_title?: string | null;
          seo_description?: string | null;
          featured?: boolean;
          bestseller?: boolean;
          new_arrival?: boolean;
          origin?: string | null;
          shelf_life?: string | null;
          ingredients?: string[] | null;
          shipping_title?: string | null;
          shipping_note?: string | null;
          highlights?: string[] | null;
          tags?: string[] | null;
          sort_order?: number;
          thali_image_path?: string | null;
          published?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          slug?: string;
          name?: string;
          description?: string;
          long_description?: string | null;
          category_id?: string | null;
          subcategory_id?: string | null;
          source_name?: string | null;
          seasonal?: boolean;
          spice_note?: string | null;
          dietary?: string[] | null;
          badge?: string | null;
          tagline?: string | null;
          rating?: number | null;
          review_count?: number | null;
          seo_title?: string | null;
          seo_description?: string | null;
          featured?: boolean;
          bestseller?: boolean;
          new_arrival?: boolean;
          origin?: string | null;
          shelf_life?: string | null;
          ingredients?: string[] | null;
          shipping_title?: string | null;
          shipping_note?: string | null;
          highlights?: string[] | null;
          tags?: string[] | null;
          sort_order?: number;
          thali_image_path?: string | null;
          published?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      product_variants: {
        Row: {
          id: string;
          product_id: string;
          label: string;
          sku: string;
          price_paise: number;
          mrp_paise: number | null;
          weight_g: number | null;
          selling_unit: SellingUnit;
          quantity_value: number | null;
          stock_qty: number;
          low_stock_threshold: number;
          available: boolean;
          sort_order: number;
          created_at: string;
        };
        Insert: {
          id?: string;
          product_id: string;
          label: string;
          sku: string;
          price_paise: number;
          mrp_paise?: number | null;
          weight_g?: number | null;
          selling_unit?: SellingUnit;
          quantity_value?: number | null;
          stock_qty?: number;
          low_stock_threshold?: number;
          available?: boolean;
          sort_order?: number;
          created_at?: string;
        };
        Update: {
          id?: string;
          product_id?: string;
          label?: string;
          sku?: string;
          price_paise?: number;
          mrp_paise?: number | null;
          weight_g?: number | null;
          selling_unit?: SellingUnit;
          quantity_value?: number | null;
          stock_qty?: number;
          low_stock_threshold?: number;
          available?: boolean;
          sort_order?: number;
          created_at?: string;
        };
        Relationships: [];
      };
      attribute_definitions: {
        Row: {
          id: string;
          key: string;
          label: string;
          data_type: AttributeDataType;
          options: Json | null;
          unit: string | null;
          description: string | null;
          active: boolean;
          filterable: boolean;
          filter_group: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          key: string;
          label: string;
          data_type: AttributeDataType;
          options?: Json | null;
          unit?: string | null;
          description?: string | null;
          active?: boolean;
          filterable?: boolean;
          filter_group?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          key?: string;
          label?: string;
          data_type?: AttributeDataType;
          options?: Json | null;
          unit?: string | null;
          description?: string | null;
          active?: boolean;
          filterable?: boolean;
          filter_group?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      category_attribute_rules: {
        Row: {
          id: string;
          category_id: string;
          subcategory_id: string | null;
          attribute_id: string;
          required: boolean;
          sort_order: number;
        };
        Insert: {
          id?: string;
          category_id: string;
          subcategory_id?: string | null;
          attribute_id: string;
          required?: boolean;
          sort_order?: number;
        };
        Update: {
          id?: string;
          category_id?: string;
          subcategory_id?: string | null;
          attribute_id?: string;
          required?: boolean;
          sort_order?: number;
        };
        Relationships: [];
      };
      product_attribute_values: {
        Row: {
          id: string;
          product_id: string;
          attribute_id: string;
          value_text: string | null;
          value_number: number | null;
          value_boolean: boolean | null;
          value_json: Json | null;
        };
        Insert: {
          id?: string;
          product_id: string;
          attribute_id: string;
          value_text?: string | null;
          value_number?: number | null;
          value_boolean?: boolean | null;
          value_json?: Json | null;
        };
        Update: {
          id?: string;
          product_id?: string;
          attribute_id?: string;
          value_text?: string | null;
          value_number?: number | null;
          value_boolean?: boolean | null;
          value_json?: Json | null;
        };
        Relationships: [];
      };
      product_images: {
        Row: {
          id: string;
          product_id: string;
          storage_path: string;
          alt: string | null;
          sort_order: number;
        };
        Insert: {
          id?: string;
          product_id: string;
          storage_path: string;
          alt?: string | null;
          sort_order?: number;
        };
        Update: {
          id?: string;
          product_id?: string;
          storage_path?: string;
          alt?: string | null;
          sort_order?: number;
        };
        Relationships: [];
      };
      carts: {
        Row: {
          id: string;
          user_id: string | null;
          session_id: string | null;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id?: string | null;
          session_id?: string | null;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string | null;
          session_id?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      cart_items: {
        Row: {
          id: string;
          cart_id: string;
          variant_id: string;
          qty: number;
        };
        Insert: {
          id?: string;
          cart_id: string;
          variant_id: string;
          qty: number;
        };
        Update: {
          id?: string;
          cart_id?: string;
          variant_id?: string;
          qty?: number;
        };
        Relationships: [];
      };
      addresses: {
        Row: {
          id: string;
          user_id: string;
          name: string;
          phone: string;
          line1: string;
          line2: string | null;
          city: string;
          state: string;
          pincode: string;
          is_default: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          name: string;
          phone: string;
          line1: string;
          line2?: string | null;
          city: string;
          state: string;
          pincode: string;
          is_default?: boolean;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          name?: string;
          phone?: string;
          line1?: string;
          line2?: string | null;
          city?: string;
          state?: string;
          pincode?: string;
          is_default?: boolean;
          created_at?: string;
        };
        Relationships: [];
      };
      shipping_zones: {
        Row: {
          id: string;
          name: string;
          rules: Json;
          active: boolean;
        };
        Insert: {
          id?: string;
          name: string;
          rules?: Json;
          active?: boolean;
        };
        Update: {
          id?: string;
          name?: string;
          rules?: Json;
          active?: boolean;
        };
        Relationships: [];
      };
      orders: {
        Row: {
          id: string;
          order_number: string;
          invoice_number: string | null;
          user_id: string | null;
          status: OrderStatus;
          payment_method: PaymentMethod;
          payment_status: PaymentStatus;
          razorpay_order_id: string | null;
          razorpay_payment_id: string | null;
          subtotal_paise: number;
          discount_paise: number;
          prepaid_discount_paise: number;
          cod_fee_paise: number;
          shipping_paise: number;
          total_paise: number;
          coupon_id: string | null;
          coupon_code: string | null;
          address_snapshot: Json;
          customer_email: string | null;
          customer_phone: string | null;
          notes: string | null;
          courier_name: string | null;
          awb_code: string | null;
          shipment_id: string | null;
          tracking_url: string | null;
          shipping_status: string | null;
          shipping_error: string | null;
          pickup_scheduled_at: string | null;
          pickup_token: string | null;
          pickup_error: string | null;
          label_url: string | null;
          manifest_url: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          order_number: string;
          invoice_number?: string | null;
          user_id?: string | null;
          status?: OrderStatus;
          payment_method: PaymentMethod;
          payment_status?: PaymentStatus;
          razorpay_order_id?: string | null;
          razorpay_payment_id?: string | null;
          subtotal_paise: number;
          discount_paise?: number;
          prepaid_discount_paise?: number;
          cod_fee_paise?: number;
          shipping_paise?: number;
          total_paise: number;
          coupon_id?: string | null;
          coupon_code?: string | null;
          address_snapshot: Json;
          customer_email?: string | null;
          customer_phone?: string | null;
          notes?: string | null;
          courier_name?: string | null;
          awb_code?: string | null;
          shipment_id?: string | null;
          tracking_url?: string | null;
          shipping_status?: string | null;
          shipping_error?: string | null;
          pickup_scheduled_at?: string | null;
          pickup_token?: string | null;
          pickup_error?: string | null;
          label_url?: string | null;
          manifest_url?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          order_number?: string;
          invoice_number?: string | null;
          user_id?: string | null;
          status?: OrderStatus;
          payment_method?: PaymentMethod;
          payment_status?: PaymentStatus;
          razorpay_order_id?: string | null;
          razorpay_payment_id?: string | null;
          subtotal_paise?: number;
          discount_paise?: number;
          prepaid_discount_paise?: number;
          cod_fee_paise?: number;
          shipping_paise?: number;
          total_paise?: number;
          coupon_id?: string | null;
          coupon_code?: string | null;
          address_snapshot?: Json;
          customer_email?: string | null;
          customer_phone?: string | null;
          notes?: string | null;
          courier_name?: string | null;
          awb_code?: string | null;
          shipment_id?: string | null;
          tracking_url?: string | null;
          shipping_status?: string | null;
          shipping_error?: string | null;
          pickup_scheduled_at?: string | null;
          pickup_token?: string | null;
          pickup_error?: string | null;
          label_url?: string | null;
          manifest_url?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      order_items: {
        Row: {
          id: string;
          order_id: string;
          variant_id: string | null;
          qty: number;
          unit_price_paise: number;
          name_snapshot: string;
          sku_snapshot: string | null;
        };
        Insert: {
          id?: string;
          order_id: string;
          variant_id?: string | null;
          qty: number;
          unit_price_paise: number;
          name_snapshot: string;
          sku_snapshot?: string | null;
        };
        Update: {
          id?: string;
          order_id?: string;
          variant_id?: string | null;
          qty?: number;
          unit_price_paise?: number;
          name_snapshot?: string;
          sku_snapshot?: string | null;
        };
        Relationships: [];
      };
      inventory_logs: {
        Row: {
          id: string;
          variant_id: string;
          delta: number;
          reason: string;
          order_id: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          variant_id: string;
          delta: number;
          reason: string;
          order_id?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          variant_id?: string;
          delta?: number;
          reason?: string;
          order_id?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      enquiries: {
        Row: {
          id: string;
          type: EnquiryType;
          payload: Json;
          status: EnquiryStatus;
          created_at: string;
        };
        Insert: {
          id?: string;
          type: EnquiryType;
          payload?: Json;
          status?: EnquiryStatus;
          created_at?: string;
        };
        Update: {
          id?: string;
          type?: EnquiryType;
          payload?: Json;
          status?: EnquiryStatus;
          created_at?: string;
        };
        Relationships: [];
      };
      subscribers: {
        Row: {
          id: string;
          email: string;
          created_at: string;
          unsubscribed_at: string | null;
          unsubscribe_token: string;
        };
        Insert: {
          id?: string;
          email: string;
          created_at?: string;
          unsubscribed_at?: string | null;
          unsubscribe_token?: string;
        };
        Update: {
          id?: string;
          email?: string;
          created_at?: string;
          unsubscribed_at?: string | null;
          unsubscribe_token?: string;
        };
        Relationships: [];
      };
      email_broadcasts: {
        Row: {
          id: string;
          subject: string;
          body_html: string;
          recipient_count: number;
          sent_count: number;
          failed_count: number;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          subject: string;
          body_html: string;
          recipient_count?: number;
          sent_count?: number;
          failed_count?: number;
          created_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          subject?: string;
          body_html?: string;
          recipient_count?: number;
          sent_count?: number;
          failed_count?: number;
          created_by?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      offer_leads: {
        Row: {
          id: string;
          full_name: string;
          phone: string;
          email: string | null;
          coupon_code: string;
          source: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          full_name: string;
          phone: string;
          email?: string | null;
          coupon_code?: string;
          source?: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          full_name?: string;
          phone?: string;
          email?: string | null;
          coupon_code?: string;
          source?: string;
          created_at?: string;
        };
        Relationships: [];
      };
      content_blocks: {
        Row: {
          id: string;
          page_key: string;
          section_key: string;
          content: Json;
          updated_at: string;
        };
        Insert: {
          id?: string;
          page_key: string;
          section_key: string;
          content?: Json;
          updated_at?: string;
        };
        Update: {
          id?: string;
          page_key?: string;
          section_key?: string;
          content?: Json;
          updated_at?: string;
        };
        Relationships: [];
      };
      outlets: {
        Row: {
          id: string;
          name: string;
          address: string;
          lat: number | null;
          lng: number | null;
          hours: string | null;
          phone: string | null;
          sort_order: number;
          published: boolean;
        };
        Insert: {
          id?: string;
          name: string;
          address: string;
          lat?: number | null;
          lng?: number | null;
          hours?: string | null;
          phone?: string | null;
          sort_order?: number;
          published?: boolean;
        };
        Update: {
          id?: string;
          name?: string;
          address?: string;
          lat?: number | null;
          lng?: number | null;
          hours?: string | null;
          phone?: string | null;
          sort_order?: number;
          published?: boolean;
        };
        Relationships: [];
      };
      coupons: {
        Row: {
          id: string;
          code: string;
          type: CouponType;
          value: number;
          min_order_paise: number;
          max_discount_paise: number | null;
          active: boolean;
          starts_at: string | null;
          expires_at: string | null;
          usage_limit: number | null;
          used_count: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          code: string;
          type: CouponType;
          value: number;
          min_order_paise?: number;
          max_discount_paise?: number | null;
          active?: boolean;
          starts_at?: string | null;
          expires_at?: string | null;
          usage_limit?: number | null;
          used_count?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          code?: string;
          type?: CouponType;
          value?: number;
          min_order_paise?: number;
          max_discount_paise?: number | null;
          active?: boolean;
          starts_at?: string | null;
          expires_at?: string | null;
          usage_limit?: number | null;
          used_count?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      media_assets: {
        Row: {
          id: string;
          storage_path: string;
          alt: string | null;
          folder: string | null;
          uploaded_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          storage_path: string;
          alt?: string | null;
          folder?: string | null;
          uploaded_by?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          storage_path?: string;
          alt?: string | null;
          folder?: string | null;
          uploaded_by?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      combos: {
        Row: {
          id: string;
          slug: string;
          name: string;
          description: string | null;
          image_url: string | null;
          sku: string | null;
          price_paise: number;
          mrp_paise: number | null;
          featured: boolean;
          published: boolean;
          starts_at: string | null;
          ends_at: string | null;
          sort_order: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          slug: string;
          name: string;
          description?: string | null;
          image_url?: string | null;
          sku?: string | null;
          price_paise: number;
          mrp_paise?: number | null;
          featured?: boolean;
          published?: boolean;
          starts_at?: string | null;
          ends_at?: string | null;
          sort_order?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          slug?: string;
          name?: string;
          description?: string | null;
          image_url?: string | null;
          sku?: string | null;
          price_paise?: number;
          mrp_paise?: number | null;
          featured?: boolean;
          published?: boolean;
          starts_at?: string | null;
          ends_at?: string | null;
          sort_order?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      combo_items: {
        Row: {
          id: string;
          combo_id: string;
          product_id: string | null;
          variant_id: string | null;
          qty: number;
          sort_order: number;
        };
        Insert: {
          id?: string;
          combo_id: string;
          product_id?: string | null;
          variant_id?: string | null;
          qty?: number;
          sort_order?: number;
        };
        Update: {
          id?: string;
          combo_id?: string;
          product_id?: string | null;
          variant_id?: string | null;
          qty?: number;
          sort_order?: number;
        };
        Relationships: [];
      };
      webhook_events: {
        Row: {
          id: string;
          provider: string;
          event_type: string | null;
          received_at: string;
        };
        Insert: {
          id: string;
          provider?: string;
          event_type?: string | null;
          received_at?: string;
        };
        Update: {
          id?: string;
          provider?: string;
          event_type?: string | null;
          received_at?: string;
        };
        Relationships: [];
      };
      integration_tokens: {
        Row: {
          provider: string;
          token: string;
          expires_at: string;
          updated_at: string;
        };
        Insert: {
          provider: string;
          token: string;
          expires_at: string;
          updated_at?: string;
        };
        Update: {
          provider?: string;
          token?: string;
          expires_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      decrement_stock: {
        Args: {
          p_variant_id: string;
          p_qty: number;
          p_order_id: string;
        };
        Returns: Database["public"]["Tables"]["product_variants"]["Row"];
      };
      confirm_order_payment: {
        Args: {
          p_order_id: string;
          p_razorpay_payment_id?: string | null;
        };
        Returns: Database["public"]["Tables"]["orders"]["Row"];
      };
      reserve_cod_order_stock: {
        Args: { p_order_id: string };
        Returns: Database["public"]["Tables"]["orders"]["Row"];
      };
      admin_cancel_order: {
        Args: { p_order_id: string };
        Returns: undefined;
      };
      admin_delete_order: {
        Args: { p_order_id: string };
        Returns: undefined;
      };
      admin_dashboard_kpis: {
        Args: Record<string, never>;
        Returns: Json;
      };
      admin_order_status_counts: {
        Args: Record<string, never>;
        Returns: { status: string; order_count: number }[];
      };
      admin_top_products: {
        Args: { p_limit?: number };
        Returns: { name: string; sold: number; revenue_paise: number }[];
      };
      admin_order_daily_series: {
        Args: { p_since: string };
        Returns: { day: string; order_count: number; revenue_paise: number }[];
      };
      admin_customer_order_stats: {
        Args: Record<string, never>;
        Returns: {
          customer_key: string;
          order_count: number;
          spent_paise: number;
        }[];
      };
      redeem_coupon: {
        Args: {
          p_coupon_id: string;
          p_subtotal_paise: number;
        };
        Returns: number;
      };
      reorder_products: {
        Args: {
          ids: string[];
        };
        Returns: undefined;
      };
    };
    Enums: {
      user_role: UserRole;
      coupon_type: CouponType;
      order_status: OrderStatus;
      payment_status: PaymentStatus;
      payment_method: PaymentMethod;
      enquiry_type: EnquiryType;
      enquiry_status: EnquiryStatus;
    };
    CompositeTypes: Record<string, never>;
  };
};
