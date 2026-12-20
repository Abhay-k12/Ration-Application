package com.rationApplication.RationApplication.entity;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;
import org.springframework.data.annotation.Id;
import org.springframework.data.mongodb.core.index.Indexed;
import org.springframework.data.mongodb.core.mapping.Document;

@Data
@NoArgsConstructor
@AllArgsConstructor
@Document(collection = "ChatAttachment")
public class ChatAttachment {

    @Id
    private String id;

    @Indexed
    private String conversationId;

    private String uploadedBy;

    private String receiverUsername;

    private String fileName;

    private String contentType;

    private long size;

    private byte[] data;

    private long createdAt;
}
