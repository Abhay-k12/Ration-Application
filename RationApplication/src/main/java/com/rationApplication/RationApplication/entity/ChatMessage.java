package com.rationApplication.RationApplication.entity;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;
import org.springframework.data.annotation.Id;
import org.springframework.data.mongodb.core.index.Indexed;
import org.springframework.data.mongodb.core.mapping.Document;

import java.util.ArrayList;
import java.util.List;

@Data
@NoArgsConstructor
@AllArgsConstructor
@Document(collection = "ChatMessage")
public class ChatMessage {

    @Id
    private String id;

    @Indexed
    private String conversationId;

    @Indexed
    private String senderUsername;

    @Indexed
    private String receiverUsername;

    /**
     * TEXT, IMAGE, or DOCUMENT
     */
    private String messageType;

    private String text;

    private String attachmentId;

    private String attachmentName;

    private String attachmentMimeType;

    private Long attachmentSize;

    @Indexed
    private long createdAt;

    private boolean isRead;

    private boolean edited;

    private Long editedAt;

    private boolean deletedForEveryone;

    private List<String> deletedForUsers = new ArrayList<>();
}
